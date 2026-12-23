import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  SessionSummary,
  ShiftPresetItem,
  TimetableSessionItem,
  masterApi,
  teachingApi,
} from '../../api';
import { SessionRow } from '../../components/SessionRow';
import { IconCalendar, IconCheckSquare, IconEye, IconX } from '../../components/Icons';
import {
  Badge,
  Btn,
  Card,
  EmptyState,
  ErrorState,
  FilterChipBar,
  Loading,
  PageHeader,
  SegmentedControl,
  UiSelect,
  errMsg,
  fmtDate,
  fmtTime,
  label,
  todayVn,
  useAsync,
  useToast,
} from '../../ui';

type ScheduleView = 'day' | 'week' | 'month' | 'list';
type SchedulePerspective = 'CLASS' | 'INSTRUCTOR' | 'ROOM' | 'CAMPUS';
type SessionVisualTone = 'scheduled' | 'completed' | 'draft' | 'cancelled';

const FALLBACK_SHIFTS: ShiftPresetItem[] = [
  { id: 'sh1', code: 'CA1', title: 'Ca 1 Sáng', start_time: '07:30', end_time: '09:00', periods_count: 2 },
  { id: 'sh2', code: 'CA2', title: 'Ca 2 Sáng', start_time: '09:15', end_time: '10:45', periods_count: 2 },
  { id: 'sh3', code: 'CA3', title: 'Ca Chiều', start_time: '14:00', end_time: '15:30', periods_count: 2 },
  { id: 'sh4', code: 'CA4', title: 'Ca Tối', start_time: '18:30', end_time: '20:30', periods_count: 2.5 },
];

const CALENDAR_WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const MONTH_WEEKDAY_HEADERS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

const WEEKDAY_VN: Record<number, string> = {
  0: 'Chủ nhật',
  1: 'Thứ 2',
  2: 'Thứ 3',
  3: 'Thứ 4',
  4: 'Thứ 5',
  5: 'Thứ 6',
  6: 'Thứ 7',
};

const SESSION_TONE_LABEL: Record<SessionVisualTone, string> = {
  scheduled: 'Đã lên lịch · Công bố',
  completed: 'Đã kết thúc',
  draft: 'Bản nháp thời khóa biểu',
  cancelled: 'Đã hủy / Báo nghỉ',
};

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00+07:00`);
  return new Date(d.getTime() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
};

const mondayOf = (date: string) => {
  const day = new Date(`${date}T12:00:00+07:00`).getUTCDay();
  return addDays(date, day === 0 ? -6 : 1 - day);
};

const monthBounds = (anchor: string) => {
  const ym = anchor.slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { first: `${ym}-01`, last: `${ym}-${String(lastDay).padStart(2, '0')}`, ym, year: y, month: m };
};

const shiftMonthAnchor = (anchor: string, delta: number) => {
  const [y, m] = anchor.slice(0, 7).split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1 + delta, 1));
  const ny = next.getUTCFullYear();
  const nm = String(next.getUTCMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}-01`;
};

const dayMonth = (date: string) => {
  const [, m, d] = date.split('-');
  return `${d}/${m}`;
};

const weekdayLabel = (date: string) => {
  const dow = new Date(`${date}T12:00:00+07:00`).getUTCDay();
  return WEEKDAY_VN[dow] || '';
};

const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00+07:00`).toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  });

const toMinutes = (hhmm: string) => {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
};

const cleanShiftTitle = (sh: ShiftPresetItem) =>
  sh.title.replace(/\s*\([^)]*\)\s*$/, '').trim() || sh.code;

const getSessionTone = (s: TimetableSessionItem): SessionVisualTone => {
  if (s.session_status === 'CANCELLED') return 'cancelled';
  if (s.session_status === 'COMPLETED') return 'completed';
  if (s.schedule_state === 'DRAFT' || s.schedule_state === 'UNSCHEDULED') return 'draft';
  return 'scheduled';
};

const resolveShiftCode = (s: TimetableSessionItem, shifts: ShiftPresetItem[]): string => {
  if (s.shift_code && shifts.some((sh) => sh.code === s.shift_code)) {
    return s.shift_code;
  }
  const exact = shifts.find((sh) => sh.start_time === s.start_time);
  if (exact) return exact.code;
  const startMin = toMinutes(s.start_time);
  const inside = shifts.find((sh) => startMin >= toMinutes(sh.start_time) && startMin < toMinutes(sh.end_time));
  if (inside) return inside.code;
  const nearest = shifts.find((sh) => Math.abs(startMin - toMinutes(sh.start_time)) <= 30);
  if (nearest) return nearest.code;
  return '__OTHER__';
};

/** Bộ chọn ngày / tuần gọn trong thanh điều hướng khung lịch. */
const ScheduleDatePicker: React.FC<{
  mode: 'day' | 'week';
  anchorDate: string;
  today: string;
  onSelect: (date: string) => void;
}> = ({ mode, anchorDate, today, onSelect }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [viewYear, setViewYear] = useState(() => Number(anchorDate.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(() => Number(anchorDate.slice(5, 7)) - 1);

  const selectedMonday = mondayOf(anchorDate);
  const selectedWeekEnd = addDays(selectedMonday, 6);
  const currentMonday = mondayOf(today);
  const currentWeekEnd = addDays(currentMonday, 6);
  const isCurrent = mode === 'day' ? anchorDate === today : selectedMonday === currentMonday;

  useEffect(() => {
    if (!open) return undefined;
    setViewYear(Number(anchorDate.slice(0, 4)));
    setViewMonth(Number(anchorDate.slice(5, 7)) - 1);
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, anchorDate]);

  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;
  const weeks = useMemo(() => {
    const firstOfMonth = `${monthPrefix}-01`;
    const gridStart = mondayOf(firstOfMonth);
    const rows: Array<{ monday: string; dates: string[] }> = [];
    for (let w = 0; w < 6; w += 1) {
      const rowMonday = addDays(gridStart, w * 7);
      if (w === 5 && !rowMonday.startsWith(monthPrefix)) break;
      rows.push({
        monday: rowMonday,
        dates: Array.from({ length: 7 }, (_, d) => addDays(rowMonday, d)),
      });
    }
    return rows;
  }, [monthPrefix]);

  const shiftPickerMonth = (delta: number) => {
    const next = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(next.getUTCFullYear());
    setViewMonth(next.getUTCMonth());
  };

  const triggerLabel =
    mode === 'day'
      ? isCurrent
        ? 'Chọn ngày'
        : fmtDate(anchorDate)
      : isCurrent
        ? 'Chọn tuần'
        : `${dayMonth(selectedMonday)}–${dayMonth(selectedWeekEnd)}/${selectedMonday.slice(0, 4)}`;

  return (
    <div ref={wrapRef} className="t-tt-week-picker">
      <Btn
        small
        className={!isCurrent ? 't-tt-week-btn--active tabular-nums' : 'tabular-nums'}
        icon={<IconCalendar size={14} />}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={mode === 'day' ? 'Chọn ngày từ lịch' : 'Chọn tuần từ lịch'}
      >
        {triggerLabel}
      </Btn>
      {open && (
        <div
          className="t-tt-week-picker__popover"
          role="dialog"
          aria-label={mode === 'day' ? 'Chọn ngày từ lịch' : 'Chọn tuần từ lịch'}
        >
          <div className="t-tt-week-picker__head">
            <button
              type="button"
              className="t-tt-week-picker__nav-btn"
              onClick={() => shiftPickerMonth(-1)}
              aria-label="Tháng trước"
            >
              ‹
            </button>
            <span className="t-tt-week-picker__month tabular-nums">
              Tháng {viewMonth + 1} / {viewYear}
            </span>
            <button
              type="button"
              className="t-tt-week-picker__nav-btn"
              onClick={() => shiftPickerMonth(1)}
              aria-label="Tháng sau"
            >
              ›
            </button>
          </div>
          <div className="t-tt-week-picker__weekdays">
            {CALENDAR_WEEKDAY_SHORT.map((wd) => (
              <span key={wd}>{wd}</span>
            ))}
          </div>
          <div className="t-tt-week-picker__rows">
            {weeks.map((wk) =>
              mode === 'week' ? (
                <button
                  key={wk.monday}
                  type="button"
                  className={`t-tt-week-picker__row${wk.monday === selectedMonday ? ' is-selected' : ''}`}
                  title={`Tuần ${dayMonth(wk.monday)}–${dayMonth(wk.dates[6])}`}
                  onClick={() => {
                    onSelect(wk.monday);
                    setOpen(false);
                  }}
                >
                  {wk.dates.map((d) => (
                    <span
                      key={d}
                      className={`t-tt-week-picker__day tabular-nums${!d.startsWith(monthPrefix) ? ' is-outside' : ''}${d === today ? ' is-today' : ''}`}
                    >
                      {Number(d.slice(8, 10))}
                    </span>
                  ))}
                </button>
              ) : (
                <div key={wk.monday} className="t-tt-week-picker__row">
                  {wk.dates.map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={`t-tt-week-picker__day-btn tabular-nums${!d.startsWith(monthPrefix) ? ' is-outside' : ''}${d === today ? ' is-today' : ''}${d === anchorDate ? ' is-selected' : ''}`}
                      onClick={() => {
                        onSelect(d);
                        setOpen(false);
                      }}
                    >
                      {Number(d.slice(8, 10))}
                    </button>
                  ))}
                </div>
              )
            )}
          </div>
          <div className="t-tt-week-picker__foot">
            <Btn
              small
              variant="ghost"
              className="tabular-nums"
              onClick={() => {
                onSelect(mode === 'day' ? today : currentMonday);
                setOpen(false);
              }}
            >
              {mode === 'day'
                ? `Hôm nay (${dayMonth(today)})`
                : `Tuần này (${dayMonth(currentMonday)}–${dayMonth(currentWeekEnd)})`}
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
};

interface PopoverState {
  session: TimetableSessionItem;
  rect: DOMRect;
  pinned: boolean;
}

/** Popup nổi xem chi tiết lịch buổi học khi hover / nhấn chọn khung buổi học. */
const SessionDetailPopover: React.FC<{
  state: PopoverState;
  shiftName: string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onClose: () => void;
}> = ({ state, shiftName, onMouseEnter, onMouseLeave, onClose }) => {
  const popRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: -9999, left: -9999 });

  useLayoutEffect(() => {
    const computePos = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 12;
      const gap = 10;
      const popW = popRef.current?.offsetWidth || Math.min(340, vw - margin * 2);
      const popH = popRef.current?.offsetHeight || 310;
      const { rect } = state;

      let left = rect.right + gap;
      if (left + popW > vw - margin) {
        if (rect.left - gap - popW >= margin) {
          left = rect.left - gap - popW;
        } else {
          left = Math.max(margin, Math.min(vw - popW - margin, rect.left + (rect.width - popW) / 2));
        }
      }

      let top = rect.top;
      if (top + popH > vh - margin) {
        top = Math.max(margin, vh - popH - margin);
      }
      if (top < margin) top = margin;

      setCoords({ top, left });
    };

    computePos();
  }, [state]);

  const { session: s } = state;
  const tone = getSessionTone(s);

  return createPortal(
    <div
      ref={popRef}
      role="dialog"
      aria-label={`Chi tiết buổi học ${s.title}`}
      className="t-sched-popover"
      style={{ top: coords.top, left: coords.left }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className={`t-sched-popover__head t-sched-popover__head--${tone}`}>
        <div className="t-sched-popover__status-row">
          <span className={`t-sched-popover__status t-sched-popover__status--${tone}`}>
            <span className={`t-sched-legend__dot t-sched-legend__dot--${tone}`} aria-hidden="true" />
            {SESSION_TONE_LABEL[tone]}
            {s.session_kind === 'MAKEUP' ? ' · Dạy bù' : ''}
          </span>
          <button
            type="button"
            className="t-sched-popover__close"
            onClick={onClose}
            aria-label="Đóng chi tiết buổi học"
          >
            <IconX size={14} />
          </button>
        </div>
        <div className="t-sched-popover__class">
          {s.class_title || s.class_code}
          {s.class_title && s.class_code && (
            <span className="t-sched-popover__code">({s.class_code})</span>
          )}
        </div>
        <p className="t-sched-popover__title">{s.title}</p>
      </div>

      <div className="t-sched-popover__body">
        <div className="t-sched-popover__row">
          <span className="t-sched-popover__label">Thời gian</span>
          <span className="t-sched-popover__val tabular-nums">
            {weekdayLabel(s.date)}, {fmtDate(s.date)}
            <span className="t-sched-popover__sub">
              {s.start_time} – {s.end_time}
              {shiftName ? ` · ${shiftName}` : ''}
              {s.planned_periods ? ` · ${s.planned_periods} tiết` : ''}
            </span>
          </span>
        </div>

        <div className="t-sched-popover__row">
          <span className="t-sched-popover__label">Giảng viên</span>
          <span className="t-sched-popover__val">
            {s.instructor_name || 'Chưa phân công'}
            {s.is_substitute && <span className="t-sched-popover__sub">Giảng viên dạy thay</span>}
          </span>
        </div>

        <div className="t-sched-popover__row">
          <span className="t-sched-popover__label">Cơ sở</span>
          <span className="t-sched-popover__val">
            {s.campus_name || s.campus_code || 'Chưa gán cơ sở'}
            {s.campus_name && s.campus_code && (
              <span className="t-sched-popover__sub">Mã cơ sở: {s.campus_code}</span>
            )}
          </span>
        </div>

        <div className="t-sched-popover__row">
          <span className="t-sched-popover__label">Phòng học</span>
          <span className="t-sched-popover__val">
            {s.classroom_name || s.classroom_code || 'Chưa gán phòng'}
            {(s.classroom_code || s.classroom_capacity) && (
              <span className="t-sched-popover__sub tabular-nums">
                {[
                  s.classroom_name && s.classroom_code ? `Mã phòng: ${s.classroom_code}` : '',
                  s.classroom_capacity ? `Sức chứa ${s.classroom_capacity} chỗ` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
          </span>
        </div>

        <div className="t-sched-popover__row">
          <span className="t-sched-popover__label">Hình thức</span>
          <span className="t-sched-popover__val">
            {label('delivery', s.delivery_mode)} · {label('sessionKind', s.session_kind)}
          </span>
        </div>
      </div>

      <div className="t-sched-popover__foot">
        <Link className="t-btn t-btn--sm" to={`/teaching/classes/${s.class_id}`} onClick={onClose}>
          <IconEye size={14} /> Xem lớp học
        </Link>
        <Link
          className="t-btn t-btn--sm t-btn--primary"
          to={`/teaching/classes/${s.class_id}/attendance?session=${s.id}`}
          onClick={onClose}
        >
          <IconCheckSquare size={14} /> Điểm danh
        </Link>
      </div>
    </div>,
    document.body
  );
};

/** Lịch học (học viên) & Xem lịch giảng dạy đa chiều (Lưới Ca × Ngày, Tháng, Danh sách). */
export const SchedulePage: React.FC<{ studentMode?: boolean }> = ({ studentMode = false }) => {
  const toast = useToast();
  const today = todayVn();
  const [anchorDate, setAnchorDate] = useState(today);
  const [view, setView] = useState<ScheduleView>('week');
  const [perspective, setPerspective] = useState<SchedulePerspective>('CLASS');

  // Bộ lọc đa chiều
  const [cohortId, setCohortId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [classId, setClassId] = useState('');
  const [instructorId, setInstructorId] = useState('');
  const [classroomId, setClassroomId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [shiftCode, setShiftCode] = useState('');
  const [sessionStatusFilter, setSessionStatusFilter] = useState('');
  const [joiningId, setJoiningId] = useState<string | null>(null);

  // Trạng thái Popup chi tiết khi hover / chọn khung buổi học
  const [popover, setPopover] = useState<PopoverState | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClosePopover = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setPopover((cur) => (cur && !cur.pinned ? null : cur));
    }, 180);
  }, [clearCloseTimer]);

  const closePopoverNow = useCallback(() => {
    clearCloseTimer();
    setPopover(null);
  }, [clearCloseTimer]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  useEffect(() => {
    if (!popover) return undefined;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.t-sched-popover') || target?.closest('[data-sched-card="true"]')) return;
      closePopoverNow();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePopoverNow();
    };
    const onViewportChange = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target && typeof target.closest === 'function' && target.closest('.t-sched-popover')) return;
      closePopoverNow();
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [popover, closePopoverNow]);

  const handleCardMouseEnter = (session: TimetableSessionItem, el: HTMLElement) => {
    clearCloseTimer();
    const rect = el.getBoundingClientRect();
    setPopover((cur) => {
      if (cur?.pinned && cur.session.id !== session.id) return cur;
      return { session, rect, pinned: cur?.pinned && cur.session.id === session.id ? true : false };
    });
  };

  const handleCardClick = (session: TimetableSessionItem, el: HTMLElement) => {
    clearCloseTimer();
    const rect = el.getBoundingClientRect();
    setPopover((cur) => {
      if (cur?.pinned && cur.session.id === session.id) return null;
      return { session, rect, pinned: true };
    });
  };

  const handleViewChange = (nextView: ScheduleView) => {
    closePopoverNow();
    if (nextView === 'day' && mondayOf(anchorDate) === mondayOf(today)) {
      setAnchorDate(today);
    }
    setView(nextView);
  };

  const handlePerspectiveChange = (next: SchedulePerspective) => {
    closePopoverNow();
    setPerspective(next);
    setClassId('');
    setInstructorId('');
    setClassroomId('');
    setCampusId('');
  };

  const range = useMemo(() => {
    if (view === 'day') {
      return { from: anchorDate, to: anchorDate };
    }
    if (view === 'month') {
      const b = monthBounds(anchorDate);
      return { from: b.first, to: b.last };
    }
    const ws = mondayOf(anchorDate);
    return { from: ws, to: addDays(ws, 6) };
  }, [anchorDate, view]);

  // Học viên dùng API /schedule gọn nhẹ; Giảng viên / Giáo vụ dùng /timetable/grid đa chiều
  const studentReq = useAsync(
    () => (studentMode ? teachingApi.schedule({ from: range.from, to: range.to }) : Promise.resolve(null)),
    [studentMode, range.from, range.to]
  );

  const staffGridReq = useAsync(
    () =>
      studentMode
        ? Promise.resolve(null)
        : masterApi.getTimetableGrid({
            from: range.from,
            to: range.to,
            cohort_id: cohortId || undefined,
            course_id: courseId || undefined,
            class_id: classId || undefined,
            instructor_id: instructorId || undefined,
            classroom_id: classroomId || undefined,
            campus_id: campusId || undefined,
            shift_code: shiftCode || undefined,
          }),
    [studentMode, range.from, range.to, cohortId, courseId, classId, instructorId, classroomId, campusId, shiftCode]
  );

  const facilitiesReq = useAsync(
    () => (studentMode ? Promise.resolve(null) : masterApi.getFacilitiesOverview()),
    [studentMode]
  );
  const cohortsReq = useAsync(
    () => (studentMode ? Promise.resolve(null) : masterApi.listCohorts({ page_size: 100 })),
    [studentMode]
  );
  const coursesReq = useAsync(
    () => (studentMode ? Promise.resolve(null) : teachingApi.courses({ page_size: 100 })),
    [studentMode]
  );
  const classesReq = useAsync(
    () => (studentMode ? Promise.resolve(null) : teachingApi.classes({ page_size: 150 })),
    [studentMode]
  );

  const handleStudentJoin = async (s: SessionSummary) => {
    setJoiningId(s.id);
    try {
      const res = await teachingApi.joinVirtualRoom(s.id);
      if (res.is_sandbox_room) {
        toast({
          tone: 'info',
          title: 'Phòng học đang ở chế độ mô phỏng (Sandbox)',
          detail: `Link tự sinh cho ${label('virtualProvider', res.provider)} chưa nối phòng họp thật${res.provider === 'ZOOM' ? ' (mở trực tiếp sẽ báo lỗi 3.001)' : ''}. Nhờ giảng viên dán link phòng thật để tham gia.`,
        });
      } else {
        toast({
          tone: 'success',
          title: `Đã tham gia lớp học trực tuyến (${label('virtualProvider', res.provider)})`,
          detail: res.join_url,
        });
        if (res.join_url && typeof window !== 'undefined') {
          window.open(res.join_url, '_blank', 'noopener,noreferrer');
        }
      }
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể tham gia phòng học', detail: errMsg(err) });
    } finally {
      setJoiningId(null);
    }
  };

  const days = useMemo(() => {
    if (view === 'day') return [anchorDate];
    if (view === 'month') {
      const b = monthBounds(anchorDate);
      const count = Number(b.last.slice(8, 10));
      return Array.from({ length: count }, (_, i) => `${b.ym}-${String(i + 1).padStart(2, '0')}`);
    }
    const ws = mondayOf(anchorDate);
    return Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  }, [anchorDate, view]);

  const monthGridCells = useMemo(() => {
    const b = monthBounds(anchorDate);
    const start = mondayOf(b.first);
    const cells: Array<{ date: string; inMonth: boolean }> = [];
    for (let w = 0; w < 6; w += 1) {
      const rowMon = addDays(start, w * 7);
      if (w === 5 && !rowMon.startsWith(b.ym)) break;
      for (let i = 0; i < 7; i += 1) {
        const d = addDays(rowMon, i);
        cells.push({ date: d, inMonth: d.startsWith(b.ym) });
      }
    }
    return cells;
  }, [anchorDate]);

  const stepPeriod = (dir: -1 | 1) => {
    closePopoverNow();
    if (view === 'day') {
      setAnchorDate(addDays(anchorDate, dir));
    } else if (view === 'month') {
      setAnchorDate(shiftMonthAnchor(anchorDate, dir));
    } else {
      setAnchorDate(addDays(mondayOf(anchorDate), dir * 7));
    }
  };

  const jumpToCurrent = () => {
    closePopoverNow();
    setAnchorDate(today);
  };

  const currentMonday = mondayOf(today);
  const currentWeekEnd = addDays(currentMonday, 6);
  const activeMonday = mondayOf(anchorDate);
  const isCurrentPeriod =
    view === 'day'
      ? anchorDate === today
      : view === 'month'
        ? anchorDate.slice(0, 7) === today.slice(0, 7)
        : activeMonday === currentMonday;

  const currentMonthMeta = monthBounds(anchorDate);

  // Dữ liệu đã lọc & nhóm cho chế độ Giảng viên / Giáo vụ / Quản trị
  const rawItems = staffGridReq.data?.items || [];
  const filteredItems = useMemo(() => {
    if (!sessionStatusFilter) return rawItems;
    return rawItems.filter((item) => {
      const tone = getSessionTone(item);
      if (sessionStatusFilter === 'SCHEDULED') return tone === 'scheduled';
      if (sessionStatusFilter === 'COMPLETED') return tone === 'completed';
      if (sessionStatusFilter === 'DRAFT') return tone === 'draft';
      if (sessionStatusFilter === 'CANCELLED') return tone === 'cancelled';
      return true;
    });
  }, [rawItems, sessionStatusFilter]);

  const baseShifts = useMemo(() => {
    const list = facilitiesReq.data?.shifts;
    return list && list.length > 0 ? list : FALLBACK_SHIFTS;
  }, [facilitiesReq.data?.shifts]);

  const { shiftRows, slotMap, shiftNameByCode } = useMemo(() => {
    const map: Record<string, TimetableSessionItem[]> = {};
    let hasOther = false;
    for (const s of filteredItems) {
      const code = resolveShiftCode(s, baseShifts);
      if (code === '__OTHER__') hasOther = true;
      const key = `${code}__${s.date}`;
      (map[key] ||= []).push(s);
    }
    for (const k of Object.keys(map)) {
      map[k].sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time) || a.class_code.localeCompare(b.class_code));
    }

    const visibleShifts = shiftCode ? baseShifts.filter((sh) => sh.code === shiftCode) : [...baseShifts];
    if (hasOther) {
      visibleShifts.push({
        id: '__OTHER__',
        code: '__OTHER__',
        title: 'Khung giờ khác',
        start_time: '',
        end_time: '',
        periods_count: 0,
      });
    }

    const nameMap: Record<string, string> = {};
    for (const sh of baseShifts) {
      nameMap[sh.code] = cleanShiftTitle(sh);
    }

    return { shiftRows: visibleShifts, slotMap: map, shiftNameByCode: nameMap };
  }, [filteredItems, baseShifts, shiftCode]);

  const byDayStaff = useMemo(() => {
    const m: Record<string, TimetableSessionItem[]> = {};
    for (const s of filteredItems) {
      (m[s.date] ||= []).push(s);
    }
    for (const d of Object.keys(m)) {
      m[d].sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time) || a.class_code.localeCompare(b.class_code));
    }
    return m;
  }, [filteredItems]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (classId) {
      const c = (classesReq.data?.items || []).find((x) => x.id === classId);
      chips.push({ key: 'class', label: 'Lớp', valueLabel: c ? `${c.code} - ${c.title}` : classId, onRemove: () => setClassId('') });
    }
    if (instructorId) {
      const ins = (facilitiesReq.data?.instructors || []).find((x) => x.id === instructorId);
      chips.push({ key: 'instructor', label: 'Giảng viên', valueLabel: ins ? ins.full_name : instructorId, onRemove: () => setInstructorId('') });
    }
    if (classroomId) {
      const rm = (facilitiesReq.data?.classrooms || []).find((x) => x.id === classroomId);
      chips.push({ key: 'room', label: 'Phòng', valueLabel: rm ? `${rm.code} - ${rm.name}` : classroomId, onRemove: () => setClassroomId('') });
    }
    if (campusId) {
      const cp = (facilitiesReq.data?.campuses || []).find((x) => x.id === campusId);
      chips.push({ key: 'campus', label: 'Cơ sở', valueLabel: cp ? `${cp.code} - ${cp.name}` : campusId, onRemove: () => setCampusId('') });
    }
    if (cohortId) {
      const ch = (cohortsReq.data?.items || []).find((x) => x.id === cohortId);
      chips.push({ key: 'cohort', label: 'Khóa học', valueLabel: ch ? `${ch.code} - ${ch.title}` : cohortId, onRemove: () => setCohortId('') });
    }
    if (courseId) {
      const cr = (coursesReq.data?.items || []).find((x) => x.id === courseId);
      chips.push({ key: 'course', label: 'Môn học', valueLabel: cr ? `${cr.code} - ${cr.title}` : courseId, onRemove: () => setCourseId('') });
    }
    if (shiftCode) {
      const sh = baseShifts.find((x) => x.code === shiftCode);
      chips.push({ key: 'shift', label: 'Ca học', valueLabel: sh ? cleanShiftTitle(sh) : shiftCode, onRemove: () => setShiftCode('') });
    }
    if (sessionStatusFilter) {
      const labels: Record<string, string> = {
        SCHEDULED: 'Đã lên lịch',
        COMPLETED: 'Đã kết thúc',
        DRAFT: 'Bản nháp TKB',
        CANCELLED: 'Đã hủy / Báo nghỉ',
      };
      chips.push({
        key: 'status',
        label: 'Trạng thái',
        valueLabel: labels[sessionStatusFilter] || sessionStatusFilter,
        onRemove: () => setSessionStatusFilter(''),
      });
    }
    return chips;
  }, [
    classId,
    instructorId,
    classroomId,
    campusId,
    cohortId,
    courseId,
    shiftCode,
    sessionStatusFilter,
    classesReq.data?.items,
    facilitiesReq.data,
    cohortsReq.data?.items,
    coursesReq.data?.items,
    baseShifts,
  ]);

  // Chế độ Học viên
  if (studentMode) {
    const data = studentReq.data;
    const byDay: Record<string, SessionSummary[]> = {};
    (data?.items || []).forEach((s) => {
      const parsed = new Date(s.start_at);
      const d = Number.isNaN(parsed.getTime())
        ? s.start_at.slice(0, 10)
        : parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
      (byDay[d] ||= []).push(s);
    });

    return (
      <div className="t-page">
        <PageHeader
          title="Lịch học của tôi"
          subtitle={`Tổng ${(data?.items.length || 0).toLocaleString('vi-VN')} buổi học`}
        />

        <Card padded={false} className="t-sched-board">
          <div className="t-sched-board__head">
            <div className="t-sched-nav">
              <Btn small onClick={() => stepPeriod(-1)}>
                ‹ {view === 'day' ? 'Ngày trước' : view === 'month' ? 'Tháng trước' : 'Tuần trước'}
              </Btn>
              <Btn
                small
                className={isCurrentPeriod ? 't-tt-week-btn--active tabular-nums' : 'tabular-nums'}
                onClick={jumpToCurrent}
              >
                {view === 'day'
                  ? `Hôm nay (${dayMonth(today)})`
                  : view === 'month'
                    ? `Tháng ${currentMonthMeta.month} / ${currentMonthMeta.year}`
                    : `Tuần này (${dayMonth(currentMonday)}–${dayMonth(currentWeekEnd)})`}
              </Btn>
              <Btn small onClick={() => stepPeriod(1)}>
                {view === 'day' ? 'Ngày sau' : view === 'month' ? 'Tháng sau' : 'Tuần sau'} ›
              </Btn>
              {view !== 'month' && (
                <ScheduleDatePicker
                  mode={view === 'day' ? 'day' : 'week'}
                  anchorDate={anchorDate}
                  today={today}
                  onSelect={(d) => setAnchorDate(d)}
                />
              )}
            </div>

            <SegmentedControl<ScheduleView>
              ariaLabel="Kiểu hiển thị lịch học"
              value={view}
              onChange={handleViewChange}
              options={[
                { value: 'day', label: 'Ngày' },
                { value: 'week', label: 'Tuần' },
                { value: 'month', label: 'Tháng' },
                { value: 'list', label: 'Danh sách' },
              ]}
            />
          </div>

          <div style={{ padding: 14 }}>
            {studentReq.loading && !data && <Loading />}
            {studentReq.error && <ErrorState error={studentReq.error} onRetry={studentReq.reload} />}
            {data && data.items.length === 0 && (
              <EmptyState title="Không có buổi học trong khoảng thời gian này" />
            )}

            {data && data.items.length > 0 && (view === 'day' || view === 'week' || view === 'month') && (
              <div
                className="t-week"
                style={view === 'day' ? { gridTemplateColumns: 'minmax(0, 1fr)' } : undefined}
              >
                {days
                  .filter((d) => view !== 'month' || (byDay[d] && byDay[d].length > 0))
                  .map((d) => (
                    <div key={d} className="t-day" data-today={d === today}>
                      <h3>{dayLabel(d)}</h3>
                      {(byDay[d] || []).map((s) => (
                        <div key={s.id} className="t-day-event" data-cancelled={s.session_status === 'CANCELLED'}>
                          <strong className="tabular-nums">
                            {fmtTime(s.start_at)}–{fmtTime(s.end_at)}
                          </strong>
                          <span>
                            Lớp {s.class_code} · {s.title}
                          </span>
                          <span className="t-sub">
                            {s.virtual_room ? s.virtual_room.room_title : String(s.room_or_link || 'Chưa gán phòng')}
                          </span>
                          {s.virtual_room && s.session_status !== 'CANCELLED' && (
                            <div style={{ marginTop: 8 }}>
                              <Btn small variant="primary" loading={joiningId === s.id} onClick={() => handleStudentJoin(s)}>
                                Vào phòng học
                              </Btn>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
              </div>
            )}

            {data && data.items.length > 0 && view === 'list' && (
              <div>
                {data.items.map((s) => (
                  <SessionRow
                    key={s.id}
                    s={s}
                    showDate
                    classLink={false}
                    actions={
                      s.virtual_room && s.session_status !== 'CANCELLED' ? (
                        <Btn small variant="primary" loading={joiningId === s.id} onClick={() => handleStudentJoin(s)}>
                          Vào phòng học
                        </Btn>
                      ) : (
                        <span />
                      )
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
    );
  }

  const resetAllFilters = () => {
    setClassId('');
    setInstructorId('');
    setClassroomId('');
    setCampusId('');
    setCohortId('');
    setCourseId('');
    setShiftCode('');
    setSessionStatusFilter('');
  };

  const activePopoverShiftName = popover
    ? shiftNameByCode[resolveShiftCode(popover.session, baseShifts)] || ''
    : '';

  return (
    <div className="t-page">
      <PageHeader
        title="Lịch giảng dạy"
        subtitle={`Tổng ${filteredItems.length.toLocaleString('vi-VN')} buổi học`}
        actions={
          <Link className="t-btn t-btn--primary" to="/teaching/timetable">
            <IconCalendar size={15} /> Điều phối thời khóa biểu
          </Link>
        }
      />

      {/* Thanh điều khiển góc nhìn, chế độ lịch & bộ lọc gọn 2 tầng */}
      <div className="t-sched-controls">
        <div className="t-sched-controls__top">
          <div className="t-sched-controls__group">
            <span className="t-sched-controls__label">Xem theo:</span>
            <SegmentedControl<SchedulePerspective>
              ariaLabel="Chọn góc nhìn lịch giảng dạy"
              value={perspective}
              onChange={handlePerspectiveChange}
              options={[
                { value: 'CLASS', label: 'Lớp học' },
                { value: 'INSTRUCTOR', label: 'Giảng viên' },
                { value: 'ROOM', label: 'Phòng học' },
                { value: 'CAMPUS', label: 'Cơ sở' },
              ]}
            />
          </div>

          <div className="t-sched-controls__group">
            <SegmentedControl<ScheduleView>
              ariaLabel="Chọn khung thời gian hiển thị"
              value={view}
              onChange={handleViewChange}
              options={[
                { value: 'day', label: 'Ngày' },
                { value: 'week', label: 'Tuần' },
                { value: 'month', label: 'Tháng' },
                { value: 'list', label: 'Danh sách' },
              ]}
            />
          </div>
        </div>

        <div className="t-sched-filters-row">
          <div className="t-sched-filter-grid">
            {perspective === 'CLASS' && (
              <UiSelect
                className="t-input t-sched-filter-primary"
                aria-label="Chọn lớp môn học"
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
              >
                <option value="">Tất cả lớp môn học</option>
                {(classesReq.data?.items || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} - {c.title}
                  </option>
                ))}
              </UiSelect>
            )}
            {perspective === 'INSTRUCTOR' && (
              <UiSelect
                className="t-input t-sched-filter-primary"
                aria-label="Chọn giảng viên"
                value={instructorId}
                onChange={(e) => setInstructorId(e.target.value)}
              >
                <option value="">Tất cả giảng viên</option>
                {(facilitiesReq.data?.instructors || []).map((ins) => (
                  <option key={ins.id} value={ins.id}>
                    {ins.full_name} ({ins.code})
                  </option>
                ))}
              </UiSelect>
            )}
            {perspective === 'ROOM' && (
              <UiSelect
                className="t-input t-sched-filter-primary"
                aria-label="Chọn phòng học"
                value={classroomId}
                onChange={(e) => setClassroomId(e.target.value)}
              >
                <option value="">Tất cả phòng học</option>
                {(facilitiesReq.data?.classrooms || []).map((rm) => (
                  <option key={rm.id} value={rm.id}>
                    {rm.code} - {rm.name}
                  </option>
                ))}
              </UiSelect>
            )}
            {perspective === 'CAMPUS' && (
              <UiSelect
                className="t-input t-sched-filter-primary"
                aria-label="Chọn cơ sở"
                value={campusId}
                onChange={(e) => setCampusId(e.target.value)}
              >
                <option value="">Tất cả cơ sở</option>
                {(facilitiesReq.data?.campuses || []).map((cp) => (
                  <option key={cp.id} value={cp.id}>
                    {cp.code} - {cp.name}
                  </option>
                ))}
              </UiSelect>
            )}

            <UiSelect
              className="t-input"
              aria-label="Lọc theo khóa học"
              value={cohortId}
              onChange={(e) => setCohortId(e.target.value)}
            >
              <option value="">Tất cả khóa học</option>
              {(cohortsReq.data?.items || []).map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.code} - {ch.title}
                </option>
              ))}
            </UiSelect>

            <UiSelect
              className="t-input"
              aria-label="Lọc theo môn học"
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
            >
              <option value="">Tất cả môn học</option>
              {(coursesReq.data?.items || []).map((cr) => (
                <option key={cr.id} value={cr.id}>
                  {cr.code} - {cr.title}
                </option>
              ))}
            </UiSelect>

            <UiSelect
              className="t-input"
              aria-label="Lọc theo ca học"
              value={shiftCode}
              onChange={(e) => setShiftCode(e.target.value)}
            >
              <option value="">Tất cả ca học</option>
              {baseShifts.map((sh) => (
                <option key={sh.code} value={sh.code}>
                  {sh.title}
                </option>
              ))}
            </UiSelect>

            <UiSelect
              className="t-input"
              aria-label="Lọc trạng thái buổi"
              value={sessionStatusFilter}
              onChange={(e) => setSessionStatusFilter(e.target.value)}
            >
              <option value="">Mọi trạng thái</option>
              <option value="SCHEDULED">Đã lên lịch</option>
              <option value="COMPLETED">Đã kết thúc</option>
              <option value="DRAFT">Bản nháp TKB</option>
              <option value="CANCELLED">Đã hủy / Báo nghỉ</option>
            </UiSelect>
          </div>

          <FilterChipBar inline chips={activeFilterChips} onResetAll={resetAllFilters} />
        </div>
      </div>

      {/* Khung lịch giảng dạy chính */}
      <Card padded={false} className="t-sched-board">
        <div className="t-sched-board__head">
          <div className="t-sched-nav">
            <Btn small onClick={() => stepPeriod(-1)}>
              ‹ {view === 'day' ? 'Ngày trước' : view === 'month' ? 'Tháng trước' : 'Tuần trước'}
            </Btn>
            <Btn
              small
              className={isCurrentPeriod ? 't-tt-week-btn--active tabular-nums' : 'tabular-nums'}
              onClick={jumpToCurrent}
            >
              {view === 'day'
                ? `Hôm nay (${dayMonth(today)})`
                : view === 'month'
                  ? `Tháng ${currentMonthMeta.month} / ${currentMonthMeta.year}`
                  : `Tuần này (${dayMonth(currentMonday)}–${dayMonth(currentWeekEnd)})`}
            </Btn>
            <Btn small onClick={() => stepPeriod(1)}>
              {view === 'day' ? 'Ngày sau' : view === 'month' ? 'Tháng sau' : 'Tuần sau'} ›
            </Btn>
            {view !== 'month' && (
              <ScheduleDatePicker
                mode={view === 'day' ? 'day' : 'week'}
                anchorDate={anchorDate}
                today={today}
                onSelect={(d) => {
                  closePopoverNow();
                  setAnchorDate(d);
                }}
              />
            )}
            {view === 'month' && !isCurrentPeriod && (
              <Btn small variant="ghost" onClick={jumpToCurrent}>
                Về tháng này
              </Btn>
            )}
          </div>

          {/* Chú giải màu khung biểu thị trạng thái */}
          <div className="t-sched-legend" aria-label="Chú giải màu trạng thái buổi học">
            <span className="t-sched-legend__item">
              <span className="t-sched-legend__dot t-sched-legend__dot--scheduled" aria-hidden="true" />
              Đã lên lịch
            </span>
            <span className="t-sched-legend__item">
              <span className="t-sched-legend__dot t-sched-legend__dot--completed" aria-hidden="true" />
              Đã kết thúc
            </span>
            <span className="t-sched-legend__item">
              <span className="t-sched-legend__dot t-sched-legend__dot--draft" aria-hidden="true" />
              Bản nháp
            </span>
            <span className="t-sched-legend__item">
              <span className="t-sched-legend__dot t-sched-legend__dot--cancelled" aria-hidden="true" />
              Đã hủy
            </span>
          </div>
        </div>

        {staffGridReq.loading && !staffGridReq.data && (
          <div className="t-sched-empty-wrap">
            <Loading rows={5} />
          </div>
        )}

        {staffGridReq.error && (
          <div className="t-sched-empty-wrap">
            <ErrorState error={staffGridReq.error} onRetry={staffGridReq.reload} />
          </div>
        )}

        {/* Chế độ lưới Ca × Ngày (Tuần / Ngày) */}
        {!staffGridReq.error && (staffGridReq.data || !staffGridReq.loading) && (view === 'week' || view === 'day') && (
          <div className="t-sched-grid-wrap">
            <table className={`t-sched-table${view === 'day' ? ' t-sched-table--day' : ''}`}>
              <thead>
                <tr>
                  <th className="t-sched-shift-head">Ca / Giờ</th>
                  {days.map((d) => {
                    const isToday = d === today;
                    return (
                      <th key={d} className={`t-sched-day-head${isToday ? ' is-today' : ''}`}>
                        <div className="t-sched-day-head__inner">
                          <span className="t-sched-day-head__weekday">{weekdayLabel(d)}</span>
                          <span className="t-sched-day-head__date tabular-nums">
                            {view === 'day' ? fmtDate(d) : dayMonth(d)}
                          </span>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {shiftRows.map((sh) => (
                  <tr key={sh.code}>
                    <td className="t-sched-shift-col">
                      <span className="t-sched-shift-name">{cleanShiftTitle(sh)}</span>
                      {sh.start_time && sh.end_time && (
                        <span className="t-sched-shift-time tabular-nums">
                          {sh.start_time} – {sh.end_time}
                        </span>
                      )}
                    </td>
                    {days.map((d) => {
                      const items = slotMap[`${sh.code}__${d}`] || [];
                      const isToday = d === today;
                      return (
                        <td key={d} className={`t-sched-cell${isToday ? ' is-today' : ''}`}>
                          {items.length > 0 && (
                            <div
                              className={`t-sched-cell__stack${view === 'day' ? ' t-sched-cell__stack--day' : ''}`}
                            >
                              {items.map((s) => {
                                const tone = getSessionTone(s);
                                const isActive = popover?.session.id === s.id;
                                const showInlineTime =
                                  view === 'day' ||
                                  sh.code === '__OTHER__' ||
                                  s.start_time !== sh.start_time;
                                return (
                                  <button
                                    key={s.id}
                                    type="button"
                                    data-sched-card="true"
                                    className={`t-sched-card t-sched-card--${tone}${isActive ? ' is-active' : ''}`}
                                    aria-haspopup="dialog"
                                    aria-expanded={isActive}
                                    onMouseEnter={(e) => handleCardMouseEnter(s, e.currentTarget)}
                                    onMouseLeave={scheduleClosePopover}
                                    onClick={(e) => handleCardClick(s, e.currentTarget)}
                                  >
                                    <div className="t-sched-card__top">
                                      <span className="t-sched-card__class">
                                        {s.class_title || s.class_code}
                                      </span>
                                      {showInlineTime && (
                                        <span className="t-sched-card__time tabular-nums">
                                          {s.start_time}
                                        </span>
                                      )}
                                    </div>
                                    <span className="t-sched-card__title">{s.title}</span>
                                    <div className="t-sched-card__meta">
                                      <span className="t-sched-card__line">
                                        GV: {s.instructor_name || 'Chưa phân công'}
                                      </span>
                                      <span className="t-sched-card__line">
                                        {s.classroom_name || s.classroom_code || 'Chưa gán phòng'}
                                      </span>
                                      <span className="t-sched-card__line t-sched-card__line--muted">
                                        {s.campus_name || s.campus_code || 'Chưa gán cơ sở'}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Chế độ xem theo Tháng (7 cột Thứ 2 – CN) */}
        {!staffGridReq.error && (staffGridReq.data || !staffGridReq.loading) && view === 'month' && (
          <div className="t-sched-month">
            <div className="t-sched-month__weekdays">
              {MONTH_WEEKDAY_HEADERS.map((wd) => (
                <div key={wd} className="t-sched-month__weekday">
                  {wd}
                </div>
              ))}
            </div>
            <div className="t-sched-month__grid">
              {monthGridCells.map(({ date, inMonth }) => {
                const items = inMonth ? byDayStaff[date] || [] : [];
                const isToday = date === today;
                const maxShow = 3;
                const overflow = items.length - maxShow;
                return (
                  <div
                    key={date}
                    className={`t-sched-month__cell${!inMonth ? ' is-outside' : ''}${isToday ? ' is-today' : ''}`}
                  >
                    <button
                      type="button"
                      className="t-sched-month__day-btn tabular-nums"
                      title={`Xem chi tiết lịch ngày ${fmtDate(date)}`}
                      onClick={() => {
                        closePopoverNow();
                        setAnchorDate(date);
                        setView('day');
                      }}
                    >
                      {Number(date.slice(8, 10))}
                    </button>
                    {items.slice(0, maxShow).map((s) => {
                      const tone = getSessionTone(s);
                      const isActive = popover?.session.id === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          data-sched-card="true"
                          className={`t-sched-month__pill t-sched-card--${tone}${isActive ? ' is-active' : ''}`}
                          onMouseEnter={(e) => handleCardMouseEnter(s, e.currentTarget)}
                          onMouseLeave={scheduleClosePopover}
                          onClick={(e) => handleCardClick(s, e.currentTarget)}
                        >
                          <span className="t-sched-month__pill-head">
                            <span className="tabular-nums">{s.start_time}</span>
                            <span className="t-sched-month__pill-class t-sched-card__class">
                              {s.class_title || s.class_code}
                            </span>
                          </span>
                          <span className="t-sched-month__pill-sub">
                            {s.classroom_code || s.classroom_name || s.title}
                          </span>
                        </button>
                      );
                    })}
                    {overflow > 0 && (
                      <button
                        type="button"
                        className="t-sched-month__more tabular-nums"
                        onClick={() => {
                          closePopoverNow();
                          setAnchorDate(date);
                          setView('day');
                        }}
                      >
                        +{overflow} buổi khác
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Chế độ Danh sách */}
        {!staffGridReq.error && view === 'list' && staffGridReq.data && filteredItems.length === 0 && (
          <div className="t-sched-empty-wrap">
            <EmptyState title="Không có buổi học nào khớp bộ lọc hiện tại" />
          </div>
        )}

        {!staffGridReq.error && view === 'list' && filteredItems.length > 0 && (
          <div className="t-table-wrap">
            <table className="t-table t-sched-list-table">
              <thead>
                <tr>
                  <th className="t-date-col">Ngày &amp; Giờ</th>
                  <th className="t-num-col">Số tiết</th>
                  <th className="t-code-col">Mã lớp</th>
                  <th>Tên lớp &amp; Buổi học</th>
                  <th>Giảng viên</th>
                  <th>Cơ sở &amp; Phòng học</th>
                  <th>Trạng thái</th>
                  <th className="t-actions-col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((s) => (
                  <tr key={s.id}>
                    <td className="t-date-col">
                      <div className="trn-cell-stack">
                        <strong className="tabular-nums">{fmtDate(s.date)}</strong>
                        <span className="t-sub tabular-nums">
                          {s.start_time} – {s.end_time}
                        </span>
                      </div>
                    </td>
                    <td className="t-num-col tabular-nums">{s.planned_periods}</td>
                    <td className="t-code-col">{s.class_code}</td>
                    <td>
                      <div className="trn-cell-stack">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong>{s.class_title || s.class_code}</strong>
                          {s.session_kind === 'MAKEUP' && <Badge kind="sessionKind" value="MAKEUP" />}
                        </div>
                        <span className="t-sub">{s.title}</span>
                      </div>
                    </td>
                    <td>
                      <div className="trn-cell-stack">
                        <span>{s.instructor_name || '—'}</span>
                        {s.is_substitute && <span className="t-sub">Dạy thay</span>}
                      </div>
                    </td>
                    <td>
                      <div className="trn-cell-stack">
                        <span>{s.classroom_name || s.classroom_code || '—'}</span>
                        <span className="t-sub">{s.campus_name || s.campus_code || '—'}</span>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <Badge kind="scheduleState" value={s.schedule_state} />
                        <Badge kind="sessionStatus" value={s.session_status} />
                      </div>
                    </td>
                    <td className="t-actions-col">
                      <div className="t-course-row-actions">
                        <Link
                          className="t-icon-action"
                          to={`/teaching/classes/${s.class_id}`}
                          aria-label={`Xem chi tiết lớp ${s.class_code}`}
                          title="Xem chi tiết lớp môn học"
                        >
                          <IconEye size={15} />
                        </Link>
                        <Link
                          className="t-icon-action t-icon-action--primary"
                          to={`/teaching/classes/${s.class_id}/attendance?session=${s.id}`}
                          aria-label={`Điểm danh buổi ${s.title}`}
                          title="Điểm danh buổi học"
                        >
                          <IconCheckSquare size={15} />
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

      {popover && (
        <SessionDetailPopover
          state={popover}
          shiftName={activePopoverShiftName}
          onMouseEnter={clearCloseTimer}
          onMouseLeave={scheduleClosePopover}
          onClose={closePopoverNow}
        />
      )}
    </div>
  );
};
