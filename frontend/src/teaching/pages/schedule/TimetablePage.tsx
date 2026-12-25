import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiHttpError } from '../../../api/elearningClient';
import {
  CampusItem,
  ClassroomItem,
  FacilitiesOverview,
  ShiftPresetItem,
  TimetableAuditReport,
  TimetableSessionItem,
  TimetableSlotHint,
  UnscheduledSessionItem,
  masterApi,
  teachingApi,
} from '../../api';
import { Badge,
  Btn,
  Card,
  ErrorState,
  Field,
  FilterChipBar,
  Loading,
  Modal,
  PageHeader,
  Tabs,
  Tone,
  errMsg,
  fmtDate,
  label,
  todayVn,
  useAsync,
  useToast, UiSelect,
  NumberInput,
} from '../../ui';
import { IconCalendar, IconCheck, IconSparkles, IconX } from '../../components/Icons';
import { TimetableFacilitiesPanel } from './TimetableFacilitiesPanel';

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00+07:00`);
  return new Date(d.getTime() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
};

const mondayOf = (date: string) => {
  const day = new Date(`${date}T12:00:00+07:00`).getUTCDay();
  return addDays(date, day === 0 ? -6 : 1 - day);
};

const dayShort = (date: string) =>
  new Date(`${date}T12:00:00+07:00`).toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  });

const dayMonth = (date: string) => {
  const [, m, d] = date.split('-');
  return `${d}/${m}`;
};

const CALENDAR_WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const WeekCalendarPicker: React.FC<{
  weekStart: string;
  today: string;
  onSelectWeek: (monday: string) => void;
}> = ({ weekStart, today, onSelectWeek }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [viewYear, setViewYear] = useState(() => Number(weekStart.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(() => Number(weekStart.slice(5, 7)) - 1);

  const currentMonday = mondayOf(today);
  const currentWeekEnd = addDays(currentMonday, 6);
  const isCurrentWeek = weekStart === currentMonday;
  const weekEnd = addDays(weekStart, 6);

  useEffect(() => {
    if (!open) return undefined;
    setViewYear(Number(weekStart.slice(0, 4)));
    setViewMonth(Number(weekStart.slice(5, 7)) - 1);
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
  }, [open, weekStart]);

  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;
  const weeks = useMemo(() => {
    const firstOfMonth = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-01`;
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
  }, [viewYear, viewMonth, monthPrefix]);

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(next.getUTCFullYear());
    setViewMonth(next.getUTCMonth());
  };

  return (
    <div ref={wrapRef} className="t-tt-week-picker">
      <Btn
        small
        className={!isCurrentWeek ? 't-tt-week-btn--active tabular-nums' : 'tabular-nums'}
        icon={<IconCalendar size={14} />}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Chọn tuần từ lịch"
      >
        {isCurrentWeek ? 'Chọn tuần' : `${dayMonth(weekStart)}-${dayMonth(weekEnd)}/${weekStart.slice(0, 4)}`}
      </Btn>
      {open && (
        <div className="t-tt-week-picker__popover" role="dialog" aria-label="Chọn tuần từ lịch">
          <div className="t-tt-week-picker__head">
            <button
              type="button"
              className="t-tt-week-picker__nav-btn"
              onClick={() => shiftMonth(-1)}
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
              onClick={() => shiftMonth(1)}
              aria-label="Tháng sau"
            >
              ›
            </button>
          </div>
          <div className="t-tt-week-picker__weekdays">
            {CALENDAR_WEEKDAY_HEADERS.map((wd) => (
              <span key={wd}>{wd}</span>
            ))}
          </div>
          <div className="t-tt-week-picker__rows">
            {weeks.map((wk) => {
              const selected = wk.monday === weekStart;
              const end = wk.dates[6];
              return (
                <button
                  key={wk.monday}
                  type="button"
                  className={`t-tt-week-picker__row${selected ? ' is-selected' : ''}`}
                  title={`Tuần ${dayMonth(wk.monday)}–${dayMonth(end)}`}
                  onClick={() => {
                    onSelectWeek(wk.monday);
                    setOpen(false);
                  }}
                >
                  {wk.dates.map((d) => {
                    const isOutside = !d.startsWith(monthPrefix);
                    const isToday = d === today;
                    return (
                      <span
                        key={d}
                        className={`t-tt-week-picker__day tabular-nums${isOutside ? ' is-outside' : ''}${isToday ? ' is-today' : ''}`}
                      >
                        {Number(d.slice(8, 10))}
                      </span>
                    );
                  })}
                </button>
              );
            })}
          </div>
          <div className="t-tt-week-picker__foot">
            <Btn
              small
              variant="ghost"
              className="tabular-nums"
              onClick={() => {
                onSelectWeek(currentMonday);
                setOpen(false);
              }}
            >
              Tuần này ({dayMonth(currentMonday)}-{dayMonth(currentWeekEnd)})
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
};

const WEEKDAYS = [
  { v: 1, l: 'Thứ 2' },
  { v: 2, l: 'Thứ 3' },
  { v: 3, l: 'Thứ 4' },
  { v: 4, l: 'Thứ 5' },
  { v: 5, l: 'Thứ 6' },
  { v: 6, l: 'Thứ 7' },
  { v: 0, l: 'Chủ nhật' },
];

type TimetableTab = 'board' | 'campuses' | 'classrooms' | 'shifts' | 'holidays' | 'availability';

const resolveTimetableTab = (raw: string | null): TimetableTab => {
  if (raw === 'facilities' || raw === 'campuses') return 'campuses';
  if (raw === 'classrooms' || raw === 'shifts' || raw === 'holidays' || raw === 'availability') return raw;
  return 'board';
};

export const TimetablePage: React.FC = () => {
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const today = todayVn();
  const tab: TimetableTab = resolveTimetableTab(sp.get('tab'));
  const setTab = (nextTab: TimetableTab) => {
    const next = new URLSearchParams(sp);
    if (nextTab === 'board') next.delete('tab');
    else next.set('tab', nextTab);
    setSp(next, { replace: true });
  };
  const [weekStart, setWeekStart] = useState(mondayOf(today));
  const currentMonday = mondayOf(today);
  const currentWeekEnd = addDays(currentMonday, 6);
  const isCurrentWeek = weekStart === currentMonday;
  const weekEnd = addDays(weekStart, 6);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);

  const [cohortId, setCohortId] = useState('');
  const [classId, setClassId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [classroomId, setClassroomId] = useState('');

  const facilitiesReq = useAsync(() => masterApi.getFacilitiesOverview(), []);
  const cohortsReq = useAsync(() => masterApi.listCohorts({ page_size: 100 }), []);
  const classesReq = useAsync(() => teachingApi.classes({ page_size: 150 }), []);
  const gridReq = useAsync(
    () =>
      masterApi.getTimetableGrid({
        from: weekStart,
        to: weekEnd,
        cohort_id: cohortId || undefined,
        class_id: classId || undefined,
        campus_id: campusId || undefined,
        classroom_id: classroomId || undefined,
      }),
    [weekStart, weekEnd, cohortId, classId, campusId, classroomId]
  );

  // Drag & Drop slot hints (2.1.1.2 — ô hợp lệ tô xanh, ô xung đột tô đỏ kèm lý do)
  const [draggingSessionId, setDraggingSessionId] = useState<string | null>(null);
  const [slotHints, setSlotHints] = useState<Record<string, TimetableSlotHint>>({});
  const [auditReport, setAuditReport] = useState<TimetableAuditReport | null>(null);
  const gridWrapRef = useRef<HTMLDivElement | null>(null);

  // Tự động cuộn trang / bảng mượt khi giữ kéo buổi học gần mép trên hoặc mép dưới màn hình
  useEffect(() => {
    if (!draggingSessionId) return;
    let pointerY: number | null = null;
    let rafId = 0;
    const EDGE_ZONE = 120;
    const MAX_SPEED = 18;

    const getScrollTargets = (): HTMLElement[] => {
      const targets: HTMLElement[] = [];
      const tableWrap = gridWrapRef.current;
      if (tableWrap && tableWrap.scrollHeight > tableWrap.clientHeight + 2) {
        targets.push(tableWrap);
      }
      const mainEl = document.querySelector<HTMLElement>('.edu-main, main');
      if (mainEl && mainEl.scrollHeight > mainEl.clientHeight + 2) {
        targets.push(mainEl);
      }
      return targets;
    };

    const scrollByDelta = (dy: number) => {
      if (dy === 0) return;
      let scrolled = false;
      for (const el of getScrollTargets()) {
        const before = el.scrollTop;
        el.scrollTop += dy;
        if (el.scrollTop !== before) {
          scrolled = true;
          break;
        }
      }
      if (!scrolled) {
        window.scrollBy(0, dy);
      }
    };

    const step = () => {
      if (pointerY !== null) {
        const vh = window.innerHeight;
        if (pointerY > vh - EDGE_ZONE) {
          const ratio = Math.min(1, (pointerY - (vh - EDGE_ZONE)) / EDGE_ZONE);
          scrollByDelta(Math.ceil(4 + ratio * MAX_SPEED));
        } else if (pointerY < EDGE_ZONE) {
          const ratio = Math.min(1, (EDGE_ZONE - pointerY) / EDGE_ZONE);
          scrollByDelta(-Math.ceil(4 + ratio * MAX_SPEED));
        }
      }
      rafId = window.requestAnimationFrame(step);
    };

    const onDragOver = (e: DragEvent) => {
      if (e.clientY > 0) pointerY = e.clientY;
    };

    const onWheel = (e: WheelEvent) => {
      if (e.deltaY !== 0) {
        scrollByDelta(e.deltaY);
      }
    };

    const stop = () => {
      pointerY = null;
    };

    window.addEventListener('dragover', onDragOver, true);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('dragend', stop, true);
    window.addEventListener('drop', stop, true);
    rafId = window.requestAnimationFrame(step);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('dragover', onDragOver, true);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('dragend', stop, true);
      window.removeEventListener('drop', stop, true);
    };
  }, [draggingSessionId]);

  // Modals cho các phương pháp xếp lịch & điều chỉnh
  const [recurrenceOpen, setRecurrenceOpen] = useState(false);
  const [autoSchedOpen, setAutoSchedOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<TimetableSessionItem | null>(null);
  const [busy, setBusy] = useState(false);

  const shifts = facilitiesReq.data?.shifts || [
    { id: 'sh1', code: 'CA1', title: 'Ca 1 Sáng', start_time: '07:30', end_time: '09:00', periods_count: 2 },
    { id: 'sh2', code: 'CA2', title: 'Ca 2 Sáng', start_time: '09:15', end_time: '10:45', periods_count: 2 },
    { id: 'sh3', code: 'CA3', title: 'Ca Chiều', start_time: '14:00', end_time: '15:30', periods_count: 2 },
    { id: 'sh4', code: 'CA4', title: 'Ca Tối', start_time: '18:30', end_time: '20:30', periods_count: 2.5 },
  ];

  const roomsInCampus = useMemo(
    () => (facilitiesReq.data?.classrooms || []).filter((r) => !campusId || r.campus_id === campusId),
    [facilitiesReq.data, campusId]
  );

  const startDragSession = async (sessionId: string) => {
    setDraggingSessionId(sessionId);
    try {
      const r = await masterApi.getTimetableSlotHints({
        session_id: sessionId,
        dates: days,
        campus_id: campusId || facilitiesReq.data?.campuses?.[0]?.id || undefined,
        classroom_id: classroomId || roomsInCampus[0]?.id || null,
      });
      const map: Record<string, TimetableSlotHint> = {};
      for (const s of r.slots) {
        map[`${s.date}__${s.shift_code}`] = s;
      }
      setSlotHints(map);
    } catch {
      setSlotHints({});
    }
  };

  const endDragSession = () => {
    setDraggingSessionId(null);
    setSlotHints({});
  };

  const handleDropOnSlot = async (
    date: string,
    shiftCode: string,
    startTime: string,
    endTime: string,
    targetRoomId?: string | null,
    targetCampusId?: string | null
  ) => {
    if (!draggingSessionId) return;
    const sid = draggingSessionId;
    endDragSession();

    const resolvedRoomId = targetRoomId && targetRoomId !== '__UNASSIGNED__' ? targetRoomId : null;
    const resolvedCampusId = targetCampusId || campusId || facilitiesReq.data?.campuses?.[0]?.id || undefined;

    try {
      await masterApi.moveTimetableSession(sid, {
        date,
        shift_code: shiftCode,
        start_time: startTime,
        end_time: endTime,
        campus_id: resolvedCampusId,
        classroom_id: resolvedRoomId,
      });
      toast({ tone: 'success', title: `Đã xếp buổi học vào ${dayShort(date)} (${startTime}–${endTime})` });
      gridReq.reload();
      facilitiesReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể xếp vào ô này', detail: errMsg(ex) });
    }
  };

  const runAudit = async () => {
    setBusy(true);
    try {
      const rep = await masterApi.auditTimetable({ cohort_id: cohortId || undefined, class_id: classId || undefined });
      setAuditReport(rep);
      toast({
        tone: rep.total_conflicts === 0 ? 'success' : 'info',
        title: rep.total_conflicts === 0 ? 'Không có xung đột thời khóa biểu' : `Phát hiện ${rep.total_conflicts} xung đột cần kiểm tra`,
      });
    } catch (ex) {
      toast({ tone: 'error', title: 'Không kiểm tra được TKB', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const runPublish = async () => {
    setBusy(true);
    try {
      const payload = classId
        ? { class_ids: [classId] }
        : cohortId
          ? { cohort_id: cohortId }
          : { all_scoped: true };
      const res = await masterApi.publishTimetable(payload);
      toast({
        tone: 'success',
        title: `Đã công bố ${res.published_sessions} buổi học chính thức`,
        detail: `Quy đổi hạn nộp ${res.assignments_due_resolved} bài tập · Gửi ${res.notifications_sent} thông báo cho GV & HV.`,
      });
      if (res.audit) setAuditReport(res.audit);
      gridReq.reload();
      facilitiesReq.reload();
    } catch (ex) {
      if (ex instanceof ApiHttpError && ex.detail?.audit) {
        setAuditReport(ex.detail.audit as TimetableAuditReport);
      }
      toast({ tone: 'error', title: 'Chưa thể công bố Thời khóa biểu', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const runSeedUnscheduled = async () => {
    setBusy(true);
    try {
      const res = await masterApi.seedUnscheduledTimetableSessions({
        class_id: classId || undefined,
        cohort_id: cohortId || undefined,
        campus_id: campusId || undefined,
      });
      if (res.created_count > 0) {
        toast({
          tone: 'success',
          title: `Đã làm mới và nạp ${res.created_count} buổi chờ xếp`,
          detail: `Từ ${res.classes_seeded} lớp môn học theo cấu hình Chia buổi học của Khung chương trình.`,
        });
      } else {
        toast({
          tone: 'info',
          title: 'Đã làm mới khay chờ xếp',
          detail:
            res.skipped_no_plan > 0
              ? `${res.skipped_no_plan} lớp chưa có cấu hình Chia buổi học trong Khung chương trình hoặc Môn học.`
              : 'Khay chờ xếp đã đồng bộ mới nhất.',
        });
      }
      gridReq.reload();
      facilitiesReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể làm mới khay chờ xếp', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  // Danh sách phòng hiển thị trực tiếp trên lưới xếp thời khóa biểu (Phòng × Ca × Ngày)
  const gridRooms = useMemo(() => {
    const base = classroomId ? roomsInCampus.filter((r) => r.id === classroomId) : roomsInCampus;
    const baseIds = new Set(base.map((r) => r.id));
    const hasUnassigned = (gridReq.data?.items || []).some((s) => !s.classroom_id || !baseIds.has(s.classroom_id));
    const list: Array<{
      id: string;
      campus_id: string;
      code: string;
      name: string;
      campus_name: string;
      floor: string;
      capacity: number;
    }> = base.map((r) => ({
      id: r.id,
      campus_id: r.campus_id,
      code: r.code,
      name: r.name,
      campus_name: r.campus_name || r.campus_code || '',
      floor: r.floor || '',
      capacity: r.capacity,
    }));
    if (hasUnassigned || list.length === 0) {
      list.push({
        id: '__UNASSIGNED__',
        campus_id: campusId || facilitiesReq.data?.campuses?.[0]?.id || '',
        code: 'Chưa gán phòng',
        name: 'Trực tuyến / Khác',
        campus_name: '',
        floor: '',
        capacity: 0,
      });
    }
    return list;
  }, [roomsInCampus, classroomId, gridReq.data?.items, campusId, facilitiesReq.data?.campuses]);

  // Nhóm các buổi theo Phòng + Ngày + Ca
  const cellSessions = useMemo(() => {
    const map: Record<string, TimetableSessionItem[]> = {};
    const validRoomIds = new Set(gridRooms.map((r) => r.id));
    for (const s of gridReq.data?.items || []) {
      const matchedShift =
        shifts.find((sh) => sh.code === s.shift_code) ||
        shifts.find((sh) => sh.start_time === s.start_time) ||
        shifts.find((sh) => s.start_time >= sh.start_time && s.start_time < sh.end_time) ||
        shifts[0];
      const roomKey = s.classroom_id && validRoomIds.has(s.classroom_id) ? s.classroom_id : '__UNASSIGNED__';
      const key = `${roomKey}__${s.date}__${matchedShift?.code || 'CA1'}`;
      (map[key] ||= []).push(s);
    }
    return map;
  }, [gridReq.data, shifts, gridRooms]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (campusId) {
      const cp = (facilitiesReq.data?.campuses || []).find((x) => x.id === campusId);
      chips.push({
        key: 'campus',
        label: 'Cơ sở',
        valueLabel: cp ? `${cp.code} - ${cp.name}` : campusId,
        onRemove: () => { setCampusId(''); setClassroomId(''); },
      });
    }
    if (classroomId) {
      const rm = (facilitiesReq.data?.classrooms || []).find((x) => x.id === classroomId);
      chips.push({
        key: 'room',
        label: 'Phòng',
        valueLabel: rm ? `${rm.code} - ${rm.name}` : classroomId,
        onRemove: () => setClassroomId(''),
      });
    }
    if (cohortId) {
      const ch = (cohortsReq.data?.items || []).find((x) => x.id === cohortId);
      chips.push({
        key: 'cohort',
        label: 'Khóa học',
        valueLabel: ch ? `${ch.code} - ${ch.title}` : cohortId,
        onRemove: () => setCohortId(''),
      });
    }
    if (classId) {
      const cl = (classesReq.data?.items || []).find((x) => x.id === classId);
      chips.push({
        key: 'class',
        label: 'Lớp môn',
        valueLabel: cl ? `${cl.code} - ${cl.title}` : classId,
        onRemove: () => setClassId(''),
      });
    }
    return chips;
  }, [campusId, classroomId, cohortId, classId, facilitiesReq.data, cohortsReq.data?.items, classesReq.data?.items]);

  return (
    <div className="t-page">
      <PageHeader title="Xếp thời khóa biểu" />

      <Tabs
        active={tab}
        onChange={(v) => setTab(v as TimetableTab)}
        tabs={[
          { id: 'board', label: 'Bảng xếp thời khóa biểu', badge: gridReq.data?.unscheduled_items.length || undefined },
          { id: 'campuses', label: 'Cơ sở', badge: facilitiesReq.data?.campuses.length || undefined },
          { id: 'classrooms', label: 'Phòng học', badge: facilitiesReq.data?.classrooms.length || undefined },
          { id: 'shifts', label: 'Ca học', badge: facilitiesReq.data?.shifts.length || undefined },
          { id: 'holidays', label: 'Ngày nghỉ', badge: facilitiesReq.data?.holidays.length || undefined },
          { id: 'availability', label: 'Lịch bận GV', badge: facilitiesReq.data?.availabilities.length || undefined },
        ]}
      />

      {tab === 'board' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Điều phối thời khóa biểu</h3>
            </div>
            <div className="t-actions">
              <Btn onClick={() => setRecurrenceOpen(true)}>Tạo mẫu lặp</Btn>
              <Btn onClick={() => setAutoSchedOpen(true)}><IconSparkles size={15} /> Xếp tự động (Nháp)</Btn>
              <Btn onClick={() => setCopyOpen(true)}>Sao chép lịch</Btn>
              <Btn loading={busy} onClick={runAudit}><IconCheck size={15} /> Kiểm tra đủ giờ &amp; xung đột</Btn>
              <Btn variant="primary" loading={busy} onClick={runPublish}>Công bố TKB</Btn>
            </div>
          </div>

          <div className="trn-toolbar-row">
            <div className="t-tt-filter-grid">
              <UiSelect className="t-input" aria-label="Lọc cơ sở đào tạo" value={campusId} onChange={(e) => { setCampusId(e.target.value); setClassroomId(''); }}>
                <option value="">Tất cả cơ sở</option>
                {(facilitiesReq.data?.campuses || []).map((cp) => (
                  <option key={cp.id} value={cp.id}>{cp.code} - {cp.name}</option>
                ))}
              </UiSelect>

              <UiSelect className="t-input" aria-label="Chọn phòng học đích khi kéo thả" value={classroomId} onChange={(e) => setClassroomId(e.target.value)}>
                <option value="">Tất cả phòng (hoặc chọn phòng đích)</option>
                {roomsInCampus.map((rm) => (
                  <option key={rm.id} value={rm.id}>
                    {rm.code} ({label('roomType', rm.room_type)} - {rm.capacity} chỗ)
                  </option>
                ))}
              </UiSelect>

              <UiSelect className="t-input" aria-label="Lọc khóa học" value={cohortId} onChange={(e) => setCohortId(e.target.value)}>
                <option value="">Tất cả khóa học</option>
                {(cohortsReq.data?.items || []).map((ch) => (
                  <option key={ch.id} value={ch.id}>{ch.code} - {ch.title}</option>
                ))}
              </UiSelect>

              <UiSelect className="t-input" aria-label="Lọc lớp môn học" value={classId} onChange={(e) => setClassId(e.target.value)}>
                <option value="">Tất cả lớp môn học</option>
                {(classesReq.data?.items || []).map((cl) => (
                  <option key={cl.id} value={cl.id}>{cl.code} - {cl.title}</option>
                ))}
              </UiSelect>
            </div>

            <FilterChipBar
              inline
              chips={activeFilterChips}
              onResetAll={() => {
                setCampusId('');
                setClassroomId('');
                setCohortId('');
                setClassId('');
              }}
            />
          </div>

          {auditReport && (
            <Card
              title={`Kết quả kiểm tra Thời khóa biểu (${auditReport.checked_classes ?? auditReport.classes.length} lớp · ${auditReport.total_conflicts ?? 0} xung đột)`}
              actions={<Btn small variant="ghost" onClick={() => setAuditReport(null)}>Đóng báo cáo</Btn>}
            >
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th className="t-code-col">Mã lớp</th>
                      <th>Tên lớp môn học</th>
                      <th className="t-num-col">Tiến độ (tiết)</th>
                      <th className="t-num-col">Buổi chưa xếp</th>
                      <th>Trạng thái đủ giờ</th>
                      <th>Xung đột chi tiết</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditReport.classes.map((cl) => {
                      const plannedPeriods = cl.planned_periods ?? cl.target_periods ?? 0;
                      const unscheduledCount = cl.unscheduled_sessions ?? cl.unscheduled_sessions_count ?? 0;
                      return (
                        <tr key={cl.class_id}>
                          <td className="t-code-col">{cl.class_code}</td>
                          <td>{cl.class_title}</td>
                          <td className="t-num-col tabular-nums">{cl.scheduled_periods ?? 0}/{plannedPeriods}</td>
                          <td className="t-num-col tabular-nums">{unscheduledCount}</td>
                          <td>
                            <Tone tone={cl.is_hours_sufficient ? 'success' : 'warning'}>
                              {cl.is_hours_sufficient ? 'Đủ thời lượng' : 'Chưa đủ tiết'}
                            </Tone>
                          </td>
                          <td>
                            {cl.conflicts.length === 0 ? (
                              <Tone tone="success">Hợp lệ 100%</Tone>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                {cl.conflicts.map((cf, i) => (
                                  <div key={i} style={{ fontSize: 12, color: 'var(--status-danger)', lineHeight: 1.4 }}>
                                    • {cf.date ? fmtDate(cf.date) : 'Lịch học'}
                                    {cf.time ? ` (${cf.time})` : ''}
                                    {cf.session_title ? ` · ${cf.session_title}` : ''}: {cf.message || 'Xung đột lịch học'}
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {gridReq.loading && !gridReq.data && <Loading rows={5} />}
          {gridReq.error && <ErrorState error={gridReq.error} onRetry={gridReq.reload} />}

          {gridReq.data && (
            <div className="t-tt-workspace">
              {/* Khay buổi học chờ xếp lịch (UNSCHEDULED) — cột dọc bên trái */}
              <Card
                className="t-tt-tray-card"
                title={`Khay chờ xếp (${gridReq.data.unscheduled_items.length})`}
                actions={
                  <Btn small variant="secondary" loading={busy} onClick={runSeedUnscheduled}>
                    Làm mới
                  </Btn>
                }
              >
                {gridReq.data.unscheduled_items.length === 0 ? (
                  <p className="t-sub" style={{ margin: 0, fontSize: 12.5 }}>
                    Chưa có buổi học chờ xếp trong bộ lọc. Các lớp môn học đã cấu hình Chia buổi học sẽ tự động hiển thị tại đây.
                  </p>
                ) : (
                  <>
                    <p className="t-tt-tray-hint">
                      Kéo thả buổi học vào ô lịch bên phải (xanh hợp lệ, đỏ xung đột).
                    </p>
                    <div className="t-tt-tray-list">
                      {gridReq.data.unscheduled_items.map((u: UnscheduledSessionItem) => (
                        <div
                          key={u.id}
                          draggable
                          onDragStart={() => startDragSession(u.id)}
                          onDragEnd={endDragSession}
                          className="t-tt-tray-item"
                        >
                          <strong className="t-nowrap" style={{ display: 'block', fontSize: 12.5 }}>{u.class_code}</strong>
                          <span style={{ display: 'block', fontSize: 12, lineHeight: 1.35 }}>
                            {u.title.replace(/^(Buổi\s*\d+\s*[:.]\s*)Bài\s*\d+(?:\.\d+)?\s*[:.\-–]?\s*/i, '$1')}
                          </span>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 2 }}>
                            <Badge kind="roomType" value={u.required_room_type} />
                            <span className="t-sub tabular-nums" style={{ margin: 0, fontSize: 11.5 }}>{u.planned_periods} tiết</span>
                          </div>
                          {u.instructor_name && <span className="t-sub" style={{ margin: 0, fontSize: 11.5 }}>GV: {u.instructor_name}</span>}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </Card>

              {/* Lưới Thời khóa biểu gọn theo Phòng × Ca học × Thứ trong tuần */}
              <Card className="t-tt-board-card" padded={false}>
                <div className="t-tt-board-head">
                  <div className="t-tt-week-nav">
                    <Btn small onClick={() => setWeekStart(addDays(weekStart, -7))}>‹ Tuần trước</Btn>
                    <Btn
                      small
                      className={isCurrentWeek ? 't-tt-week-btn--active tabular-nums' : 'tabular-nums'}
                      onClick={() => setWeekStart(currentMonday)}
                    >
                      Tuần này ({dayMonth(currentMonday)}-{dayMonth(currentWeekEnd)})
                    </Btn>
                    <Btn small onClick={() => setWeekStart(addDays(weekStart, 7))}>Tuần sau ›</Btn>
                  </div>
                  <WeekCalendarPicker
                    weekStart={weekStart}
                    today={today}
                    onSelectWeek={setWeekStart}
                  />
                </div>
                <div ref={gridWrapRef} className="t-table-wrap">
                  <table className="t-table t-tt-table">
                    <thead>
                      <tr>
                        <th className="t-tt-room-cell">Phòng</th>
                        <th className="t-tt-shift-cell">Ca / Giờ</th>
                        {days.map((d) => (
                          <th key={d} className="tabular-nums t-nowrap">{dayShort(d)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {gridRooms.map((rm) =>
                        shifts.map((sh, shIdx) => (
                          <tr
                            key={`${rm.id}__${sh.code}`}
                            style={
                              shIdx === 0
                                ? { borderTop: '2px solid var(--border-strong)' }
                                : undefined
                            }
                          >
                            {shIdx === 0 && (
                              <td rowSpan={shifts.length} className="t-tt-room-cell">
                                <div style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--text-primary)' }}>{rm.code}</div>
                                {rm.campus_name && (
                                  <div className="t-sub" style={{ margin: '2px 0 0', fontSize: 10.5, lineHeight: 1.25 }}>{rm.campus_name}</div>
                                )}
                                {rm.floor && (
                                  <div className="t-sub" style={{ margin: '1px 0 0', fontSize: 10.5 }}>{rm.floor}</div>
                                )}
                                {rm.capacity > 0 && (
                                  <div className="t-sub tabular-nums" style={{ margin: '1px 0 0', fontSize: 10.5 }}>({rm.capacity} chỗ)</div>
                                )}
                              </td>
                            )}
                            <td className="t-tt-shift-cell">
                              <strong>{sh.code}</strong>
                              <span className="t-sub t-nowrap tabular-nums">{sh.start_time}–{sh.end_time}</span>
                            </td>
                            {days.map((d) => {
                              const key = `${rm.id}__${d}__${sh.code}`;
                              const items = cellSessions[key] || [];
                              const hint = draggingSessionId ? slotHints[`${d}__${sh.code}`] : undefined;
                              const isOccupied = items.length > 0;
                              const cellBg = draggingSessionId
                                ? isOccupied
                                  ? 'var(--edu-tint-danger)'
                                  : hint && !hint.valid
                                    ? 'var(--brand-tint)'
                                    : 'var(--accent-learning-tint)'
                                : 'transparent';
                              const cellBorder = draggingSessionId
                                ? isOccupied || (hint && !hint.valid)
                                  ? '2px dashed var(--status-danger)'
                                  : '2px dashed var(--accent-learning)'
                                : '1px solid var(--border-subtle)';

                              return (
                                <td
                                  key={d}
                                  onDragOver={(e) => e.preventDefault()}
                                  onDrop={() => handleDropOnSlot(d, sh.code, sh.start_time, sh.end_time, rm.id, rm.campus_id)}
                                  className="t-tt-cell"
                                  style={{
                                    verticalAlign: 'top',
                                    backgroundColor: cellBg,
                                    border: cellBorder,
                                    transition: 'background-color 150ms cubic-bezier(0.2, 0, 0, 1)',
                                  }}
                                >
                                  {draggingSessionId && !isOccupied && hint && !hint.valid && (
                                    <div style={{ fontSize: 10.5, color: 'var(--status-danger)', fontWeight: 600, marginBottom: 3, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                      <IconX size={11} /> {hint.conflicts[0]?.message}
                                    </div>
                                  )}
                                  {draggingSessionId && !isOccupied && (!hint || hint.valid) && (
                                    <div style={{ fontSize: 10.5, color: 'var(--accent-learning)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                      <IconCheck size={11} /> Thả vào {rm.code}
                                    </div>
                                  )}
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                    {items.map((ses) => (
                                      <div
                                        key={ses.id}
                                        draggable={ses.session_status !== 'CANCELLED'}
                                        onDragStart={() => startDragSession(ses.id)}
                                        onDragEnd={endDragSession}
                                        onClick={() => setAdjustTarget(ses)}
                                        role="button"
                                        tabIndex={0}
                                        onKeyDown={(e) => { if (e.key === 'Enter') setAdjustTarget(ses); }}
                                        className="t-tt-card"
                                        title={`${ses.class_code} · ${ses.title} (${ses.start_time}–${ses.end_time})`}
                                        style={{ opacity: ses.session_status === 'CANCELLED' ? 0.55 : 1 }}
                                      >
                                        <div className="t-tt-card__head">
                                          <strong className="t-tt-card__code">{ses.class_code}</strong>
                                          <Badge kind="scheduleState" value={ses.schedule_state} />
                                        </div>
                                        <div className="t-tt-card__title">{ses.title}</div>
                                        <div className="t-tt-card__meta">
                                          {ses.instructor_name || '—'}
                                          {ses.is_substitute ? ' (Thay)' : ''}
                                          {ses.session_kind === 'MAKEUP' ? ' · Bù' : ''}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}
        </>
      )}

      {tab !== 'board' && facilitiesReq.loading && !facilitiesReq.data && <Loading rows={4} />}
      {tab !== 'board' && facilitiesReq.error && <ErrorState error={facilitiesReq.error} onRetry={facilitiesReq.reload} />}
      {tab !== 'board' && facilitiesReq.data && (
        <TimetableFacilitiesPanel
          section={tab}
          data={facilitiesReq.data}
          onChanged={() => {
            facilitiesReq.reload();
            gridReq.reload();
          }}
        />
      )}

      {recurrenceOpen && (
        <RecurrenceScheduleModal
          classes={classesReq.data?.items || []}
          facilities={facilitiesReq.data}
          onClose={() => setRecurrenceOpen(false)}
          onDone={() => {
            setRecurrenceOpen(false);
            gridReq.reload();
            facilitiesReq.reload();
          }}
        />
      )}

      {autoSchedOpen && (
        <AutoScheduleModal
          cohorts={cohortsReq.data?.items || []}
          campuses={facilitiesReq.data?.campuses || []}
          defaultWeekStart={weekStart}
          onClose={() => setAutoSchedOpen(false)}
          onDone={() => {
            setAutoSchedOpen(false);
            gridReq.reload();
            facilitiesReq.reload();
          }}
        />
      )}

      {copyOpen && (
        <CopyTimetableModal
          classes={classesReq.data?.items || []}
          defaultWeekStart={weekStart}
          onClose={() => setCopyOpen(false)}
          onDone={() => {
            setCopyOpen(false);
            gridReq.reload();
            facilitiesReq.reload();
          }}
        />
      )}

      {adjustTarget && (
        <AdjustSessionModal
          session={adjustTarget}
          facilities={facilitiesReq.data}
          onClose={() => setAdjustTarget(null)}
          onDone={() => {
            setAdjustTarget(null);
            gridReq.reload();
            facilitiesReq.reload();
          }}
        />
      )}
    </div>
  );
};

// ============================================================================
// CÁC HỘP THOẠI PHƯƠNG PHÁP XẾP LỊCH & ĐIỀU CHỈNH TRONG QUÁ TRÌNH HỌC
// ============================================================================

const RecurrenceScheduleModal: React.FC<{
  classes: Array<{ id: string; code: string; title: string }>;
  facilities?: FacilitiesOverview | null;
  onClose: () => void;
  onDone: () => void;
}> = ({ classes, facilities, onClose, onDone }) => {
  const toast = useToast();
  const [subjectClassId, setSubjectClassId] = useState(classes[0]?.id || '');
  const [startDate, setStartDate] = useState(todayVn(1));
  const [weekdays, setWeekdays] = useState<number[]>([1, 3, 5]);
  const [shiftCode, setShiftCode] = useState('CA4');
  const [campusId, setCampusId] = useState(facilities?.campuses?.[0]?.id || '');
  const [classroomId, setClassroomId] = useState('');
  const effectiveCampus = campusId || facilities?.campuses?.[0]?.id || '';
  const filteredRooms = (facilities?.classrooms || []).filter((r: ClassroomItem) => !effectiveCampus || r.campus_id === effectiveCampus);
  const effectiveRoom = classroomId || filteredRooms[0]?.id || '';
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await masterApi.generateTimetableRecurrence({
        class_id: subjectClassId,
        start_date: startDate,
        weekdays,
        shift_code: shiftCode,
        campus_id: effectiveCampus || undefined,
        classroom_id: effectiveRoom || undefined,
      });
      toast({
        tone: 'success',
        title: `Đã rải ${r.scheduled_count} buổi học theo mẫu lặp`,
        detail: r.skipped_holidays.length ? `Đã tự động bỏ qua ${r.skipped_holidays.length} ngày nghỉ lễ.` : undefined,
      });
      onDone();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể tạo lịch lặp', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo mẫu lặp (Tự động rải buổi & bỏ qua ngày nghỉ lễ)"
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="rec-form" loading={busy}>Rải buổi học</Btn>
        </>
      }
    >
      <form id="rec-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Lớp môn học" required wide>
          <UiSelect className="t-input" value={subjectClassId} onChange={(e) => setSubjectClassId(e.target.value)}>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.code} - {c.title}</option>
            ))}
          </UiSelect>
        </Field>
        <Field label="Ngày bắt đầu">
          <input className="t-input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Ca học">
          <UiSelect className="t-input" value={shiftCode} onChange={(e) => setShiftCode(e.target.value)}>
            {(facilities?.shifts || []).map((sh: ShiftPresetItem) => (
              <option key={sh.code} value={sh.code}>{sh.title}</option>
            ))}
          </UiSelect>
        </Field>
        <Field label="Các ngày học trong tuần" wide>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {WEEKDAYS.map((w) => (
              <button
                key={w.v}
                type="button"
                className={`t-btn t-btn--small ${weekdays.includes(w.v) ? 't-btn--primary' : ''}`}
                onClick={() => setWeekdays((p) => (p.includes(w.v) ? p.filter((x) => x !== w.v) : [...p, w.v]))}
              >
                {w.l}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Cơ sở">
          <UiSelect className="t-input" value={campusId} onChange={(e) => setCampusId(e.target.value)}>
            {(facilities?.campuses || []).map((cp: CampusItem) => (
              <option key={cp.id} value={cp.id}>{cp.code} - {cp.name}</option>
            ))}
          </UiSelect>
        </Field>
        <Field label="Phòng học">
          <UiSelect className="t-input" value={classroomId} onChange={(e) => setClassroomId(e.target.value)}>
            {(facilities?.classrooms || [])
              .filter((r: ClassroomItem) => r.campus_id === campusId)
              .map((r: ClassroomItem) => (
                <option key={r.id} value={r.id}>{r.code} ({label('roomType', r.room_type)} - {r.capacity} chỗ)</option>
              ))}
          </UiSelect>
        </Field>
      </form>
    </Modal>
  );
};

const AutoScheduleModal: React.FC<{
  cohorts: Array<{ id: string; code: string; title: string }>;
  campuses: Array<{ id: string; code: string; name: string }>;
  defaultWeekStart: string;
  onClose: () => void;
  onDone: () => void;
}> = ({ cohorts, campuses, defaultWeekStart, onClose, onDone }) => {
  const toast = useToast();
  const [cohortId, setCohortId] = useState(cohorts[0]?.id || '');
  const [startDate, setStartDate] = useState(defaultWeekStart);
  const [endDate, setEndDate] = useState(addDays(defaultWeekStart, 28));
  const [campusId, setCampusId] = useState(campuses[0]?.id || '');
  const effectiveCampus = campusId || campuses[0]?.id || '';
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await masterApi.autoScheduleTimetable({
        cohort_id: cohortId,
        start_date: startDate,
        end_date: endDate,
        campus_id: effectiveCampus || undefined,
      });
      toast({
        tone: 'success',
        title: `Đã sinh bản nháp tự động cho ${r.draft_placed_count} buổi học`,
        detail: r.unplaced_items.length ? `Còn ${r.unplaced_items.length} buổi chưa tìm được ô trống phù hợp.` : 'Hãy kiểm tra trên lưới rồi nhấn Công bố TKB.',
      });
      onDone();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể xếp tự động', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Xếp tự động sinh bản nháp (Ưu tiên phòng khó & sĩ số đông)"
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="auto-sched-form" loading={busy}>Sinh bản nháp TKB</Btn>
        </>
      }
    >
      <form id="auto-sched-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Chọn Khóa học cần xếp" required wide>
          <UiSelect className="t-input" value={cohortId} onChange={(e) => setCohortId(e.target.value)}>
            {cohorts.map((c) => (
              <option key={c.id} value={c.id}>{c.code} - {c.title}</option>
            ))}
          </UiSelect>
        </Field>
        <Field label="Từ ngày">
          <input className="t-input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Đến ngày">
          <input className="t-input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        <Field label="Cơ sở đào tạo" wide>
          <UiSelect className="t-input" value={campusId} onChange={(e) => setCampusId(e.target.value)}>
            {campuses.map((cp) => (
              <option key={cp.id} value={cp.id}>{cp.code} - {cp.name}</option>
            ))}
          </UiSelect>
        </Field>
      </form>
    </Modal>
  );
};

const CopyTimetableModal: React.FC<{
  classes: Array<{ id: string; code: string; title: string }>;
  defaultWeekStart: string;
  onClose: () => void;
  onDone: () => void;
}> = ({ classes, defaultWeekStart, onClose, onDone }) => {
  const toast = useToast();
  const [mode, setMode] = useState<'COPY_WEEK' | 'COPY_FROM_CLASS'>('COPY_WEEK');
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [sourceClassId, setSourceClassId] = useState(classes[0]?.id || '');
  const [targetClassId, setTargetClassId] = useState(classes[1]?.id || classes[0]?.id || '');
  const [weekStart, setWeekStart] = useState(defaultWeekStart);
  const [weeksCount, setWeeksCount] = useState(2);
  const [targetStartDate, setTargetStartDate] = useState(todayVn(7));
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload =
        mode === 'COPY_WEEK'
          ? { mode, class_id: classId, source_week_start: weekStart, weeks_count: weeksCount }
          : { mode, source_class_id: sourceClassId, target_class_id: targetClassId, target_start_date: targetStartDate };
      const r = await masterApi.copyTimetable(payload);
      toast({ tone: 'success', title: `Đã sao chép ${r.copied_count} buổi học (bỏ qua ${r.skipped_count} ô trùng/nghỉ lễ)` });
      onDone();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể sao chép lịch', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Sao chép lịch tuần / Sao chép từ lớp khác"
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="copy-tkb-form" loading={busy}>Sao chép lịch</Btn>
        </>
      }
    >
      <form id="copy-tkb-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Chế độ sao chép" wide>
          <UiSelect className="t-input" value={mode} onChange={(e) => setMode(e.target.value as 'COPY_WEEK' | 'COPY_FROM_CLASS')}>
            <option value="COPY_WEEK">Sao chép lịch tuần sang các tuần tiếp theo</option>
            <option value="COPY_FROM_CLASS">Sao chép cấu trúc lịch từ lớp khác cùng chương trình</option>
          </UiSelect>
        </Field>
        {mode === 'COPY_WEEK' ? (
          <>
            <Field label="Lớp môn học" wide>
              <UiSelect className="t-input" value={classId} onChange={(e) => setClassId(e.target.value)}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} - {c.title}</option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Tuần nguồn (Thứ Hai)">
              <input className="t-input" type="date" value={weekStart} onChange={(e) => setWeekStart(e.target.value)} />
            </Field>
            <Field label="Số tuần nhân bản tiếp theo">
              <NumberInput className="t-input tabular-nums" min={1} max={12} value={weeksCount} onChange={(e) => setWeeksCount(Number(e.target.value))} />
            </Field>
          </>
        ) : (
          <>
            <Field label="Lớp nguồn">
              <UiSelect className="t-input" value={sourceClassId} onChange={(e) => setSourceClassId(e.target.value)}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} - {c.title}</option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Lớp đích">
              <UiSelect className="t-input" value={targetClassId} onChange={(e) => setTargetClassId(e.target.value)}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} - {c.title}</option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Ngày bắt đầu áp dụng cho lớp đích" wide>
              <input className="t-input" type="date" value={targetStartDate} onChange={(e) => setTargetStartDate(e.target.value)} />
            </Field>
          </>
        )}
      </form>
    </Modal>
  );
};

const AdjustSessionModal: React.FC<{
  session: TimetableSessionItem;
  facilities?: FacilitiesOverview | null;
  onClose: () => void;
  onDone: () => void;
}> = ({ session, facilities, onClose, onDone }) => {
  const toast = useToast();
  const [action, setAction] = useState<'RESCHEDULE' | 'CANCEL_AND_MAKEUP' | 'CHANGE_STAFF_OR_ROOM'>('RESCHEDULE');
  const [reason, setReason] = useState('Điều chỉnh kế hoạch giảng dạy thực tế');
  const [newDate, setNewDate] = useState(session.date);
  const [newStart, setNewStart] = useState(session.start_time);
  const [newEnd, setNewEnd] = useState(session.end_time);
  const [makeupDate, setMakeupDate] = useState(addDays(session.date, 7));
  const [classroomId, setClassroomId] = useState(session.classroom_id || '');
  const [subInstructorId, setSubInstructorId] = useState(session.instructor_id || '');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await masterApi.adjustTimetableSession(session.id, {
        action,
        reason,
        new_date: newDate,
        new_start_time: newStart,
        new_end_time: newEnd,
        makeup_date: action === 'CANCEL_AND_MAKEUP' ? makeupDate : undefined,
        makeup_start_time: newStart,
        makeup_end_time: newEnd,
        classroom_id: classroomId || undefined,
        substitute_instructor_id: subInstructorId || undefined,
      });
      toast({ tone: 'success', title: 'Đã điều chỉnh buổi học thành công' });
      onDone();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể điều chỉnh buổi học', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Điều chỉnh buổi học — ${session.class_code}: ${session.title}`}
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Đóng</Btn>
          <Btn variant="primary" type="submit" form="adj-ses-form" loading={busy}>Áp dụng điều chỉnh</Btn>
        </>
      }
    >
      <form id="adj-ses-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Nghiệp vụ điều chỉnh" wide>
          <UiSelect className="t-input" value={action} onChange={(e) => setAction(e.target.value as 'RESCHEDULE' | 'CANCEL_AND_MAKEUP' | 'CHANGE_STAFF_OR_ROOM')}>
            <option value="RESCHEDULE">Dời buổi học sang ngày/giờ khác</option>
            <option value="CANCEL_AND_MAKEUP">Báo nghỉ buổi này & Lên lịch buổi Dạy bù</option>
            <option value="CHANGE_STAFF_OR_ROOM">Đổi Giảng viên dạy thay / Đổi phòng học</option>
          </UiSelect>
        </Field>

        {action === 'RESCHEDULE' && (
          <>
            <Field label="Ngày học mới">
              <input className="t-input" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
            </Field>
            <Field label="Khung giờ mới">
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="t-input tabular-nums" type="time" aria-label="Giờ bắt đầu mới" value={newStart} onChange={(e) => setNewStart(e.target.value)} />
                <input className="t-input tabular-nums" type="time" aria-label="Giờ kết thúc mới" value={newEnd} onChange={(e) => setNewEnd(e.target.value)} />
              </div>
            </Field>
          </>
        )}

        {action === 'CANCEL_AND_MAKEUP' && (
          <Field label="Ngày dạy bù (để trống nếu chỉ báo nghỉ)" wide>
            <input className="t-input" type="date" value={makeupDate} onChange={(e) => setMakeupDate(e.target.value)} />
          </Field>
        )}

        <Field label="Phòng học">
          <UiSelect className="t-input" value={classroomId} onChange={(e) => setClassroomId(e.target.value)}>
            <option value="">-- Giữ phòng hiện tại --</option>
            {(facilities?.classrooms || []).map((r: ClassroomItem) => (
              <option key={r.id} value={r.id}>{r.code} - {r.name} ({r.capacity} chỗ)</option>
            ))}
          </UiSelect>
        </Field>

        <Field label="Giảng viên thực dạy / Dạy thay">
          <UiSelect className="t-input" value={subInstructorId} onChange={(e) => setSubInstructorId(e.target.value)}>
            <option value="">-- Giữ giảng viên hiện tại --</option>
            {(facilities?.instructors || []).map((ins) => (
              <option key={ins.id} value={ins.id}>{ins.full_name} ({ins.code})</option>
            ))}
          </UiSelect>
        </Field>

        <Field label="Lý do điều chỉnh" required wide>
          <input className="t-input" value={reason} onChange={(e) => setReason(e.target.value)} required />
        </Field>
      </form>
    </Modal>
  );
};

// ============================================================================
