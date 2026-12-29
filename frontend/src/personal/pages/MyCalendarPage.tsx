import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ActionMenu,
  Btn,
  Card,
  CodeChip,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  NumberInput,
  PageHeader,
  SearchInput,
  SegmentedControl,
  Tone,
  errMsg,
  fmtDate,
  fmtDateTime,
  fmtTime,
  useAsync,
  useToast,
} from '../../teaching/ui';
import {
  IconArrowLeft,
  IconArrowRight,
  IconCalendar,
  IconClock,
  IconCopy,
  IconGripVertical,
  IconLayers,
  IconPlay,
  IconPlus,
} from '../../teaching/components/Icons';
import { FlexibleSessionItem, personalApi } from '../api';

type CalendarViewMode = 'DAY' | 'WEEK' | 'MONTH' | 'LIST';
type DeliveryMode = 'ONLINE' | 'OFFLINE' | 'HYBRID';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toLocalDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function toLocalInputDateTime(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function startOfWeek(d: Date): Date {
  const c = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = c.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  c.setDate(c.getDate() + diff);
  return c;
}

function addDays(d: Date, n: number): Date {
  const c = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  c.setDate(c.getDate() + n);
  return c;
}

function getSessionEndMs(s: FlexibleSessionItem): number {
  const start = new Date(s.scheduled_start_at!).getTime();
  return s.scheduled_end_at ? new Date(s.scheduled_end_at).getTime() : start + (s.duration_minutes || 60) * 60000;
}

function hasTimeOverlap(a: FlexibleSessionItem, b: FlexibleSessionItem): boolean {
  if (!a.scheduled_start_at || !b.scheduled_start_at || a.session_id === b.session_id) return false;
  if (a.lifecycle_status === 'CANCELLED' || b.lifecycle_status === 'CANCELLED') return false;
  const aStart = new Date(a.scheduled_start_at).getTime();
  const bStart = new Date(b.scheduled_start_at).getTime();
  if (Number.isNaN(aStart) || Number.isNaN(bStart)) return false;
  return aStart < getSessionEndMs(b) && bStart < getSessionEndMs(a);
}

function findOverlaps(
  startMs: number,
  endMs: number,
  sessions: FlexibleSessionItem[],
  excludeSessionId?: string
): FlexibleSessionItem[] {
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return [];
  return sessions.filter((s) => {
    if (s.session_id === excludeSessionId || !s.scheduled_start_at || s.lifecycle_status === 'CANCELLED') return false;
    const sStart = new Date(s.scheduled_start_at).getTime();
    if (Number.isNaN(sStart)) return false;
    return startMs < getSessionEndMs(s) && sStart < endMs;
  });
}

function formatTimeRange(s: FlexibleSessionItem): string {
  if (!s.scheduled_start_at) return '—';
  const startLabel = fmtTime(s.scheduled_start_at);
  const endIso = new Date(getSessionEndMs(s)).toISOString();
  return `${startLabel}–${fmtTime(endIso)}`;
}

const WEEKDAYS_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const MONTH_WEEKDAYS_VI = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

const DELIVERY_LABEL: Record<DeliveryMode, string> = {
  ONLINE: 'Trực tuyến',
  OFFLINE: 'Trực tiếp',
  HYBRID: 'Kết hợp',
};

const STATUS_META: Record<
  string,
  {
    label: string;
    tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'muted';
    variant: 'live' | 'scheduled' | 'completed' | 'cancelled';
  }
> = {
  LIVE: { label: 'Đang diễn ra', tone: 'danger', variant: 'live' },
  SCHEDULED: { label: 'Đã lên lịch', tone: 'info', variant: 'scheduled' },
  UNSCHEDULED: { label: 'Chưa xếp lịch', tone: 'warning', variant: 'scheduled' },
  COMPLETED: { label: 'Đã kết thúc', tone: 'success', variant: 'completed' },
  CANCELLED: { label: 'Đã hủy', tone: 'muted', variant: 'cancelled' },
  DRAFT: { label: 'Nháp', tone: 'muted', variant: 'cancelled' },
};

function getEventVariant(s: FlexibleSessionItem, hasConflict: boolean): string {
  if (hasConflict) return 'conflict';
  return STATUS_META[s.lifecycle_status]?.variant || 'scheduled';
}

export const MyCalendarPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [view, setView] = useState<CalendarViewMode>('WEEK');
  const [cursor, setCursor] = useState<Date>(() => new Date());
  const [allWorkspaces, setAllWorkspaces] = useState(false);
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const [unschedQuery, setUnschedQuery] = useState('');
  const [dragSessionId, setDragSessionId] = useState<string | null>(null);
  const [dropHoverKey, setDropHoverKey] = useState<string | null>(null);

  const [scheduleTarget, setScheduleTarget] = useState<FlexibleSessionItem | null>(null);
  const [scheduleWhen, setScheduleWhen] = useState('');
  const [scheduleDuration, setScheduleDuration] = useState(60);
  const [savingSchedule, setSavingSchedule] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createWhen, setCreateWhen] = useState('');
  const [createMode, setCreateMode] = useState<'SCHEDULED' | 'UNSCHEDULED'>('SCHEDULED');

  const req = useAsync(
    () => personalApi.listSessions(allWorkspaces ? { all_workspaces: 1 } : {}),
    [allWorkspaces]
  );

  const allSessions = req.data?.items || [];
  const unscheduled = useMemo(
    () => allSessions.filter((s) => s.lifecycle_status === 'UNSCHEDULED' || s.lifecycle_status === 'DRAFT'),
    [allSessions]
  );
  const filteredUnscheduled = useMemo(() => {
    const q = unschedQuery.trim().toLowerCase();
    if (!q) return unscheduled;
    return unscheduled.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.group_name || '').toLowerCase().includes(q) ||
        (s.join_code || '').toLowerCase().includes(q)
    );
  }, [unscheduled, unschedQuery]);

  const scheduled = useMemo(
    () =>
      allSessions
        .filter((s) => Boolean(s.scheduled_start_at) && s.lifecycle_status !== 'UNSCHEDULED' && s.lifecycle_status !== 'DRAFT')
        .sort((a, b) => new Date(a.scheduled_start_at!).getTime() - new Date(b.scheduled_start_at!).getTime()),
    [allSessions]
  );

  const liveSession = useMemo(
    () => allSessions.find((s) => s.lifecycle_status === 'LIVE') || null,
    [allSessions]
  );

  const byDateKey = useMemo(() => {
    const map = new Map<string, FlexibleSessionItem[]>();
    for (const s of scheduled) {
      const k = toLocalDateKey(new Date(s.scheduled_start_at!));
      const list = map.get(k) || [];
      list.push(s);
      map.set(k, list);
    }
    return map;
  }, [scheduled]);

  const conflictIds = useMemo(() => {
    const ids = new Set<string>();
    for (let i = 0; i < scheduled.length; i++) {
      for (let j = i + 1; j < scheduled.length; j++) {
        if (hasTimeOverlap(scheduled[i], scheduled[j])) {
          ids.add(scheduled[i].session_id);
          ids.add(scheduled[j].session_id);
        }
      }
    }
    return ids;
  }, [scheduled]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(cursor);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [cursor]);

  const monthCells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const gridStart = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  }, [cursor]);

  const periodCount = useMemo(() => {
    if (view === 'DAY') return (byDateKey.get(toLocalDateKey(cursor)) || []).length;
    if (view === 'WEEK') return weekDays.reduce((acc, d) => acc + (byDateKey.get(toLocalDateKey(d)) || []).length, 0);
    if (view === 'MONTH') {
      return scheduled.filter((s) => {
        const d = new Date(s.scheduled_start_at!);
        return d.getFullYear() === cursor.getFullYear() && d.getMonth() === cursor.getMonth();
      }).length;
    }
    return onlyConflicts ? scheduled.filter((s) => conflictIds.has(s.session_id)).length : scheduled.length;
  }, [view, byDateKey, cursor, weekDays, scheduled, onlyConflicts, conflictIds]);

  const listItems = useMemo(
    () => (onlyConflicts ? scheduled.filter((s) => conflictIds.has(s.session_id)) : scheduled),
    [onlyConflicts, scheduled, conflictIds]
  );

  const shiftCursor = (dir: -1 | 1) => {
    setCursor((prev) => {
      if (view === 'DAY') return addDays(prev, dir);
      if (view === 'WEEK') return addDays(prev, dir * 7);
      if (view === 'MONTH') return new Date(prev.getFullYear(), prev.getMonth() + dir, 1);
      return prev;
    });
  };

  const openDayView = (d: Date) => {
    setCursor(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
    setView('DAY');
  };

  const openScheduleModal = (s: FlexibleSessionItem, defaultDate?: Date) => {
    const base = s.scheduled_start_at ? new Date(s.scheduled_start_at) : defaultDate ? new Date(defaultDate) : new Date();
    if (!s.scheduled_start_at && !defaultDate) {
      base.setMinutes(0, 0, 0);
      base.setHours(base.getHours() + 1);
    }
    setScheduleTarget(s);
    setScheduleWhen(toLocalInputDateTime(base));
    setScheduleDuration(Number(s.duration_minutes || 60));
  };

  const handleDropOnDate = async (date: Date, explicitHour?: number) => {
    setDropHoverKey(null);
    if (!dragSessionId) return;
    const target = allSessions.find((s) => s.session_id === dragSessionId);
    setDragSessionId(null);
    if (!target) return;

    let hour = explicitHour ?? 19;
    let minute = 0;
    if (explicitHour === undefined && target.scheduled_start_at) {
      const prev = new Date(target.scheduled_start_at);
      if (!Number.isNaN(prev.getTime())) {
        hour = prev.getHours();
        minute = prev.getMinutes();
      }
    }

    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute, 0);
    const dur = Number(target.duration_minutes || 60);
    const end = new Date(start.getTime() + dur * 60000);
    try {
      await personalApi.updateSession(target.session_id, {
        scheduled_start_at: start.toISOString(),
        scheduled_end_at: end.toISOString(),
        duration_minutes: dur,
      });
      if (target.lifecycle_status === 'UNSCHEDULED' || target.lifecycle_status === 'DRAFT') {
        await personalApi.transitionSession(target.session_id, 'SCHEDULED', {
          scheduled_start_at: start.toISOString(),
          scheduled_end_at: end.toISOString(),
        });
      }
      toast({ tone: 'success', title: 'Đã xếp lịch buổi học', detail: `${target.title} · ${fmtDateTime(start.toISOString())}` });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể cập nhật lịch', detail: errMsg(ex) });
    }
  };

  const confirmSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleTarget || !scheduleWhen) return;
    const start = new Date(scheduleWhen);
    if (Number.isNaN(start.getTime())) {
      toast({ tone: 'error', title: 'Thời gian không hợp lệ' });
      return;
    }
    const dur = Math.max(15, Number(scheduleDuration || 60));
    const end = new Date(start.getTime() + dur * 60000);
    setSavingSchedule(true);
    try {
      await personalApi.updateSession(scheduleTarget.session_id, {
        scheduled_start_at: start.toISOString(),
        scheduled_end_at: end.toISOString(),
        duration_minutes: dur,
      });
      if (scheduleTarget.lifecycle_status === 'UNSCHEDULED' || scheduleTarget.lifecycle_status === 'DRAFT') {
        await personalApi.transitionSession(scheduleTarget.session_id, 'SCHEDULED', {
          scheduled_start_at: start.toISOString(),
          scheduled_end_at: end.toISOString(),
        });
      }
      toast({ tone: 'success', title: 'Đã lưu lịch buổi học' });
      setScheduleTarget(null);
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được lịch', detail: errMsg(ex) });
    } finally {
      setSavingSchedule(false);
    }
  };

  const startSessionNow = async (s: FlexibleSessionItem) => {
    try {
      if (s.lifecycle_status !== 'LIVE' && s.lifecycle_status !== 'COMPLETED' && s.lifecycle_status !== 'CANCELLED') {
        await personalApi.transitionSession(s.session_id, 'LIVE');
      }
      nav(`/personal/sessions/${s.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không bắt đầu được buổi học', detail: errMsg(ex) });
    }
  };

  const cloneSession = async (s: FlexibleSessionItem) => {
    try {
      const res = await personalApi.cloneSession(s.session_id, { copy_items: true, copy_notes: true });
      toast({ tone: 'success', title: 'Đã sao chép buổi học' });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không sao chép được', detail: errMsg(ex) });
    }
  };

  const openCreateAtSlot = (d: Date, hour = 19, mode: 'SCHEDULED' | 'UNSCHEDULED' = 'SCHEDULED') => {
    const slot = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 0, 0);
    setCreateMode(mode);
    setCreateWhen(toLocalInputDateTime(slot));
    setCreateOpen(true);
  };

  const periodTitle = useMemo(() => {
    if (view === 'DAY') return fmtDate(cursor.toISOString());
    if (view === 'WEEK') return `${fmtDate(weekDays[0].toISOString())} – ${fmtDate(weekDays[6].toISOString())}`;
    if (view === 'MONTH') return `Tháng ${cursor.getMonth() + 1}/${cursor.getFullYear()}`;
    return onlyConflicts ? 'Buổi học bị trùng giờ' : 'Tất cả buổi đã lên lịch';
  }, [view, cursor, weekDays, onlyConflicts]);

  const schedulePreview = useMemo(() => {
    if (!scheduleTarget || !scheduleWhen) return null;
    const start = new Date(scheduleWhen);
    if (Number.isNaN(start.getTime())) return null;
    const dur = Math.max(15, Number(scheduleDuration || 60));
    const end = new Date(start.getTime() + dur * 60000);
    const overlaps = findOverlaps(start.getTime(), end.getTime(), scheduled, scheduleTarget.session_id);
    return { endIso: end.toISOString(), overlaps };
  }, [scheduleTarget, scheduleWhen, scheduleDuration, scheduled]);

  const todayKey = toLocalDateKey(new Date());
  const isCurrentPeriod = useMemo(() => {
    const now = new Date();
    if (view === 'DAY') return toLocalDateKey(cursor) === todayKey;
    if (view === 'WEEK') return toLocalDateKey(startOfWeek(cursor)) === toLocalDateKey(startOfWeek(now));
    if (view === 'MONTH') return cursor.getFullYear() === now.getFullYear() && cursor.getMonth() === now.getMonth();
    return false;
  }, [view, cursor, todayKey]);

  return (
    <div className="t-page">
      <PageHeader
        title="Lịch giảng dạy cá nhân"
        subtitle={`${scheduled.length} buổi có lịch · ${unscheduled.length} buổi chưa xếp lịch${allWorkspaces ? ' · Đang gộp mọi không gian' : ''}`}
        actions={
          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`p-cal-ws-toggle${allWorkspaces ? ' is-active' : ''}`}
              aria-pressed={allWorkspaces}
              onClick={() => setAllWorkspaces((v) => !v)}
            >
              <IconLayers size={15} />
              <span>Gộp mọi không gian</span>
            </button>
            <Btn
              variant="primary"
              icon={<IconPlus size={15} />}
              onClick={() => {
                const nextHour = new Date();
                nextHour.setMinutes(0, 0, 0);
                nextHour.setHours(nextHour.getHours() + 1);
                openCreateAtSlot(nextHour, nextHour.getHours(), 'SCHEDULED');
              }}
            >
              Lên lịch buổi
            </Btn>
          </div>
        }
      />

      {liveSession && (
        <div role="region" aria-label="Buổi học đang diễn ra" className="p-cal-banner p-cal-banner--live">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 260px' }}>
            <span className="p-cal-live-dot" aria-hidden="true" />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--status-danger)' }}>ĐANG DIỄN RA</span>
                {liveSession.join_code && <CodeChip>Mã: {liveSession.join_code}</CodeChip>}
              </div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>
                {liveSession.title}
              </div>
            </div>
          </div>
          <Link
            className="t-btn t-btn--primary t-btn--small"
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            to={`/personal/sessions/${liveSession.session_id}/room`}
          >
            <IconPlay size={13} /> Vào phòng dạy
          </Link>
        </div>
      )}

      {conflictIds.size > 0 && (
        <div role="alert" className="p-cal-banner p-cal-banner--conflict">
          <div style={{ fontSize: 13, fontWeight: 500 }}>
            Phát hiện <strong className="tabular-nums">{conflictIds.size}</strong> buổi học có khung giờ bị trùng nhau. Vui lòng kiểm tra và điều chỉnh lại thời gian.
          </div>
          <Btn
            variant="secondary"
            small
            onClick={() => {
              setView('LIST');
              setOnlyConflicts(true);
            }}
          >
            Xem buổi trùng giờ
          </Btn>
        </div>
      )}

      {req.loading && !req.data ? (
        <Loading rows={6} />
      ) : req.error ? (
        <ErrorState error={req.error} onRetry={req.reload} />
      ) : (
        <div className="p-cal-layout">
          {/* Main Calendar Board */}
          <Card padded={false} className="t-sched-board">
            <div className="t-sched-board__head">
              <div className="t-sched-nav">
                {view !== 'LIST' && (
                  <>
                    <Btn
                      variant="secondary"
                      small
                      icon={<IconArrowLeft size={14} />}
                      aria-label={view === 'DAY' ? 'Ngày trước' : view === 'MONTH' ? 'Tháng trước' : 'Tuần trước'}
                      onClick={() => shiftCursor(-1)}
                    >
                      Trước
                    </Btn>
                    <Btn
                      variant={isCurrentPeriod ? 'primary' : 'secondary'}
                      small
                      onClick={() => setCursor(new Date())}
                    >
                      Hôm nay
                    </Btn>
                    <Btn
                      variant="secondary"
                      small
                      aria-label={view === 'DAY' ? 'Ngày sau' : view === 'MONTH' ? 'Tháng sau' : 'Tuần sau'}
                      onClick={() => shiftCursor(1)}
                    >
                      Sau <IconArrowRight size={14} />
                    </Btn>
                  </>
                )}
                <span className="p-cal-period-label tabular-nums">{periodTitle}</span>
              </div>

              <SegmentedControl<CalendarViewMode>
                size="sm"
                ariaLabel="Chế độ xem lịch"
                value={view}
                onChange={(next) => {
                  setView(next);
                  if (next !== 'LIST') setOnlyConflicts(false);
                }}
                options={[
                  { value: 'DAY', label: 'Ngày' },
                  { value: 'WEEK', label: 'Tuần' },
                  { value: 'MONTH', label: 'Tháng' },
                  { value: 'LIST', label: 'Danh sách' },
                ]}
              />
            </div>

            <div className="p-cal-subbar">
              <div className="t-sched-legend" aria-label="Chú thích trạng thái buổi học">
                <span className="t-sched-legend__item">
                  <span className="p-cal-legend-dot p-cal-legend-dot--live" aria-hidden="true" />
                  Đang diễn ra
                </span>
                <span className="t-sched-legend__item">
                  <span className="p-cal-legend-dot p-cal-legend-dot--scheduled" aria-hidden="true" />
                  Đã lên lịch
                </span>
                <span className="t-sched-legend__item">
                  <span className="p-cal-legend-dot p-cal-legend-dot--completed" aria-hidden="true" />
                  Đã kết thúc
                </span>
                <span className="t-sched-legend__item">
                  <span className="p-cal-legend-dot p-cal-legend-dot--cancelled" aria-hidden="true" />
                  Đã hủy
                </span>
                {conflictIds.size > 0 && (
                  <span className="t-sched-legend__item">
                    <span className="p-cal-legend-dot p-cal-legend-dot--conflict" aria-hidden="true" />
                    Trùng giờ
                  </span>
                )}
              </div>

              <div className="p-cal-subbar__right tabular-nums">
                {view === 'LIST' && onlyConflicts && (
                  <Btn variant="ghost" small onClick={() => setOnlyConflicts(false)}>
                    Hiện tất cả ({scheduled.length})
                  </Btn>
                )}
                <span>
                  {view === 'DAY' && `Trong ngày: ${periodCount} buổi`}
                  {view === 'WEEK' && `Trong tuần: ${periodCount} buổi`}
                  {view === 'MONTH' && `Trong tháng: ${periodCount} buổi`}
                  {view === 'LIST' && `Hiển thị: ${periodCount} buổi`}
                </span>
              </div>
            </div>

            {view === 'DAY' && (
              <DayTimeline
                date={cursor}
                sessions={byDateKey.get(toLocalDateKey(cursor)) || []}
                conflictIds={conflictIds}
                dragSessionId={dragSessionId}
                dropHoverKey={dropHoverKey}
                onHoverChange={setDropHoverKey}
                onDropHour={(hour) => void handleDropOnDate(cursor, hour)}
                onSlotClick={(hour) => openCreateAtSlot(cursor, hour)}
                onDragStart={setDragSessionId}
                onDragEnd={() => {
                  setDragSessionId(null);
                  setDropHoverKey(null);
                }}
                onStart={(s) => void startSessionNow(s)}
                onClone={(s) => void cloneSession(s)}
                onEditSchedule={openScheduleModal}
              />
            )}

            {view === 'WEEK' && (
              <div className="p-cal-week-wrap">
                <div className="p-cal-week-grid">
                  {weekDays.map((d, idx) => {
                    const key = toLocalDateKey(d);
                    const dayItems = byDateKey.get(key) || [];
                    const isToday = key === todayKey;
                    const isHover = dropHoverKey === key;
                    return (
                      <div
                        key={key}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dropHoverKey !== key) setDropHoverKey(key);
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                            setDropHoverKey((k) => (k === key ? null : k));
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          void handleDropOnDate(d);
                        }}
                        className={`p-cal-week-col${isToday ? ' is-today' : ''}${isHover ? ' is-drop-over' : ''}`}
                      >
                        <div className="p-cal-week-col__head">
                          <button
                            type="button"
                            className="p-cal-week-col__date-btn"
                            title={`Xem lịch chi tiết ngày ${fmtDate(d.toISOString())}`}
                            onClick={() => openDayView(d)}
                          >
                            <span className="p-cal-week-col__dow">{WEEKDAYS_VI[idx]}</span>
                            <span className="p-cal-week-col__num tabular-nums">
                              {d.getDate()}/{d.getMonth() + 1}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="p-cal-week-col__add"
                            aria-label={`Tạo buổi ngày ${fmtDate(d.toISOString())}`}
                            title={`Thêm buổi ngày ${fmtDate(d.toISOString())}`}
                            onClick={() => openCreateAtSlot(d, 19)}
                          >
                            <IconPlus size={14} />
                          </button>
                        </div>
                        <div className="p-cal-week-col__body">
                          {dayItems.length === 0 ? (
                            <button
                              type="button"
                              className="p-cal-week-col__empty"
                              onClick={() => openCreateAtSlot(d, 19)}
                            >
                              + Thêm buổi
                            </button>
                          ) : (
                            dayItems.map((s) => (
                              <SessionChip
                                key={s.session_id}
                                session={s}
                                hasConflict={conflictIds.has(s.session_id)}
                                isDragging={dragSessionId === s.session_id}
                                onDragStart={() => setDragSessionId(s.session_id)}
                                onDragEnd={() => {
                                  setDragSessionId(null);
                                  setDropHoverKey(null);
                                }}
                                onReschedule={() => openScheduleModal(s)}
                                onStart={() => void startSessionNow(s)}
                              />
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {view === 'MONTH' && (
              <div style={{ overflowX: 'auto' }}>
                <div className="t-sched-month" style={{ minWidth: 770 }}>
                  <div className="t-sched-month__weekdays">
                    {MONTH_WEEKDAYS_VI.map((wd) => (
                      <div key={wd} className="t-sched-month__weekday">
                        {wd}
                      </div>
                    ))}
                  </div>
                  <div className="t-sched-month__grid">
                    {monthCells.map((d) => {
                      const key = toLocalDateKey(d);
                      const inMonth = d.getMonth() === cursor.getMonth();
                      const isToday = key === todayKey;
                      const isHover = dropHoverKey === key;
                      const dayItems = byDateKey.get(key) || [];
                      return (
                        <div
                          key={key}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (dropHoverKey !== key) setDropHoverKey(key);
                          }}
                          onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                              setDropHoverKey((k) => (k === key ? null : k));
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            void handleDropOnDate(d);
                          }}
                          onClick={() => openCreateAtSlot(d, 19)}
                          className={`t-sched-month__cell${inMonth ? '' : ' is-outside'}${isToday ? ' is-today' : ''}${isHover ? ' is-drop-over' : ''}`}
                        >
                          <div className="p-cal-month-cell-head">
                            <button
                              type="button"
                              className="t-sched-month__day-btn tabular-nums"
                              title={`Xem ngày ${fmtDate(d.toISOString())}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openDayView(d);
                              }}
                            >
                              {d.getDate()}
                            </button>
                            {dayItems.length > 0 && (
                              <span className="t-small t-muted tabular-nums">{dayItems.length}</span>
                            )}
                          </div>

                          {dayItems.slice(0, 3).map((s) => {
                            const hasConflict = conflictIds.has(s.session_id);
                            const variant = getEventVariant(s, hasConflict);
                            return (
                              <Link
                                key={s.session_id}
                                to={`/personal/sessions/${s.session_id}/room`}
                                draggable
                                onDragStart={() => setDragSessionId(s.session_id)}
                                onDragEnd={() => {
                                  setDragSessionId(null);
                                  setDropHoverKey(null);
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className={`t-sched-month__pill t-sched-month__pill--${variant}`}
                                style={{ textDecoration: 'none' }}
                                title={`${fmtTime(s.scheduled_start_at!)} · ${s.title}${hasConflict ? ' (Trùng giờ)' : ''}`}
                              >
                                <span className="t-sched-month__pill-head">
                                  <span className="tabular-nums" style={{ flexShrink: 0 }}>
                                    {fmtTime(s.scheduled_start_at!)}
                                  </span>
                                  <span className="t-sched-month__pill-class">{s.title}</span>
                                </span>
                              </Link>
                            );
                          })}
                          {dayItems.length > 3 && (
                            <button
                              type="button"
                              className="t-sched-month__more"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDayView(d);
                              }}
                            >
                              +{dayItems.length - 3} buổi nữa
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {view === 'LIST' && (
              <div>
                {listItems.length === 0 ? (
                  <div className="t-sched-empty-wrap">
                    <EmptyState
                      title={onlyConflicts ? 'Không còn buổi nào bị trùng giờ' : 'Chưa có buổi học có lịch'}
                      text={
                        onlyConflicts
                          ? 'Mọi buổi học đã được sắp xếp khung giờ hợp lý.'
                          : 'Hãy kéo buổi chưa xếp lịch vào ngày mong muốn hoặc nhấn Lên lịch buổi.'
                      }
                      action={
                        onlyConflicts ? (
                          <Btn variant="secondary" onClick={() => setOnlyConflicts(false)}>
                            Xem tất cả buổi
                          </Btn>
                        ) : (
                          <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => openCreateAtSlot(new Date(), 19)}>
                            Lên lịch buổi
                          </Btn>
                        )
                      }
                    />
                  </div>
                ) : (
                  <div className="t-table-wrap">
                    <table className="t-table t-sched-list-table">
                      <thead>
                        <tr>
                          <th style={{ width: 170 }}>Thời gian</th>
                          <th>Buổi học</th>
                          <th style={{ width: 140 }}>Trạng thái</th>
                          <th className="t-num-col" style={{ width: 92 }}>Nội dung</th>
                          <th className="t-actions-col" style={{ width: 186 }}>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {listItems.map((s) => {
                          const meta = STATUS_META[s.lifecycle_status] || {
                            label: s.lifecycle_status,
                            tone: 'muted' as const,
                            variant: 'cancelled' as const,
                          };
                          const conflict = conflictIds.has(s.session_id);
                          return (
                            <tr key={s.session_id}>
                              <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                                <strong>{formatTimeRange(s)}</strong>
                                <div className="t-sub">
                                  {fmtDate(s.scheduled_start_at!)} · {s.duration_minutes || 60} phút
                                </div>
                              </td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <Link
                                    to={`/personal/sessions/${s.session_id}/room`}
                                    style={{ fontWeight: 600, color: 'var(--text-primary)', textDecoration: 'none' }}
                                  >
                                    {s.title}
                                  </Link>
                                  {s.join_code && <CodeChip>{s.join_code}</CodeChip>}
                                </div>
                                <div className="t-sub" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                                  <span>{s.group_name || 'Độc lập'}</span>
                                  <span>·</span>
                                  <span>{DELIVERY_LABEL[s.delivery_mode] || s.delivery_mode}</span>
                                  {conflict && (
                                    <>
                                      <span>·</span>
                                      <span style={{ color: 'var(--status-warning)', fontWeight: 600 }}>Trùng giờ</span>
                                    </>
                                  )}
                                </div>
                              </td>
                              <td>
                                <Tone tone={conflict && s.lifecycle_status === 'SCHEDULED' ? 'warning' : meta.tone}>
                                  {conflict && s.lifecycle_status === 'SCHEDULED' ? 'Trùng giờ' : meta.label}
                                </Tone>
                              </td>
                              <td className="t-num-col tabular-nums">{s.items_count} mục</td>
                              <td className="t-actions-col">
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                  <Btn variant="secondary" small onClick={() => openScheduleModal(s)}>
                                    Đổi giờ
                                  </Btn>
                                  <Btn variant="primary" small onClick={() => void startSessionNow(s)}>
                                    Mở dạy
                                  </Btn>
                                  <ActionMenu
                                    label={`Thao tác khác cho ${s.title}`}
                                    items={[
                                      {
                                        id: 'clone',
                                        label: 'Sao chép buổi học',
                                        icon: <IconCopy size={14} />,
                                        onClick: () => void cloneSession(s),
                                      },
                                    ]}
                                  />
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Sticky Unscheduled Sessions Tray */}
          <aside className="p-cal-rail" aria-label="Danh sách buổi chưa xếp lịch">
            <Card padded={false}>
              <div className="p-cal-tray__head">
                <h2 className="p-cal-tray__title">
                  <span>Chưa xếp lịch</span>
                  <span className="p-cal-tray__count tabular-nums">{unscheduled.length}</span>
                </h2>
                <button
                  type="button"
                  className="p-cal-week-col__add"
                  aria-label="Tạo buổi chưa xếp lịch"
                  title="Tạo buổi chưa xếp lịch"
                  onClick={() => openCreateAtSlot(new Date(), 19, 'UNSCHEDULED')}
                >
                  <IconPlus size={15} />
                </button>
              </div>

              <div className="p-cal-tray__body">
                {unscheduled.length === 0 ? (
                  <EmptyState
                    title="Trống"
                    text="Mọi buổi học đều đã có lịch. Bạn có thể chuẩn bị bài giảng mới để kéo vào lịch sau."
                    action={
                      <Btn
                        variant="secondary"
                        small
                        icon={<IconPlus size={14} />}
                        onClick={() => openCreateAtSlot(new Date(), 19, 'UNSCHEDULED')}
                      >
                        Tạo buổi chưa xếp
                      </Btn>
                    }
                  />
                ) : (
                  <>
                    <div className="p-cal-tray__hint">
                      <IconGripVertical size={14} />
                      <span>Kéo thả buổi vào ngày/giờ trên lịch để xếp lịch nhanh.</span>
                    </div>

                    {unscheduled.length > 4 && (
                      <SearchInput
                        value={unschedQuery}
                        onChange={setUnschedQuery}
                        placeholder="Lọc buổi chưa xếp..."
                        label="Lọc buổi chưa xếp lịch"
                      />
                    )}

                    {filteredUnscheduled.length === 0 ? (
                      <div className="t-small t-muted" style={{ padding: '8px 0', textAlign: 'center' }}>
                        Không tìm thấy buổi phù hợp.
                      </div>
                    ) : (
                      filteredUnscheduled.map((s) => (
                        <div
                          key={s.session_id}
                          draggable
                          onDragStart={() => setDragSessionId(s.session_id)}
                          onDragEnd={() => {
                            setDragSessionId(null);
                            setDropHoverKey(null);
                          }}
                          className={`p-cal-unsched-card${dragSessionId === s.session_id ? ' is-dragging' : ''}`}
                        >
                          <div className="p-cal-unsched-card__head">
                            <span className="p-cal-unsched-card__grip" aria-hidden="true">
                              <IconGripVertical size={14} />
                            </span>
                            <Link
                              to={`/personal/sessions/${s.session_id}/room`}
                              className="p-cal-unsched-card__title"
                            >
                              {s.title}
                            </Link>
                          </div>
                          <div className="p-cal-unsched-card__meta tabular-nums">
                            <span>{s.items_count} nội dung</span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <IconClock size={11} />
                              ~{s.planned_duration_minutes || s.duration_minutes || 60} phút
                            </span>
                            <span>{DELIVERY_LABEL[s.delivery_mode] || s.delivery_mode}</span>
                          </div>
                          <div className="p-cal-unsched-card__actions">
                            <Btn
                              variant="secondary"
                              small
                              icon={<IconCalendar size={13} />}
                              onClick={() => openScheduleModal(s)}
                            >
                              Xếp giờ
                            </Btn>
                            <Btn
                              variant="primary"
                              small
                              icon={<IconPlay size={13} />}
                              onClick={() => void startSessionNow(s)}
                            >
                              Dạy ngay
                            </Btn>
                          </div>
                        </div>
                      ))
                    )}
                  </>
                )}
              </div>
            </Card>
          </aside>
        </div>
      )}

      {/* Reschedule Modal */}
      {scheduleTarget && (
        <Modal
          title={`Xếp lịch: ${scheduleTarget.title}`}
          onClose={() => setScheduleTarget(null)}
          footer={
            <>
              <Btn variant="secondary" onClick={() => setScheduleTarget(null)}>
                Hủy
              </Btn>
              <Btn variant="primary" loading={savingSchedule} onClick={(e) => void confirmSchedule(e)}>
                Lưu lịch
              </Btn>
            </>
          }
        >
          <form onSubmit={(e) => void confirmSchedule(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Field label="Thời điểm bắt đầu" required>
              <input
                type="datetime-local"
                className="t-input"
                value={scheduleWhen}
                onChange={(e) => setScheduleWhen(e.target.value)}
                required
              />
            </Field>
            <Field label="Thời lượng (phút)">
              <NumberInput
                className="t-input"
                allowDecimal={false}
                value={scheduleDuration}
                onChange={(e) => setScheduleDuration(Number(e.target.value || 0))}
                min={15}
                max={480}
              />
            </Field>
            {schedulePreview && (
              <div
                className={`p-cal-preview-box${schedulePreview.overlaps.length > 0 ? ' p-cal-preview-box--warn' : ''}`}
              >
                <div className="tabular-nums">
                  Kết thúc dự kiến: <strong>{fmtDateTime(schedulePreview.endIso)}</strong>
                </div>
                {schedulePreview.overlaps.length > 0 && (
                  <div style={{ marginTop: 4, fontWeight: 500 }}>
                    Trùng giờ với: {schedulePreview.overlaps.map((o) => o.title).join(', ')}
                  </div>
                )}
              </div>
            )}
          </form>
        </Modal>
      )}

      {/* Create Scheduled Session Modal */}
      {createOpen && (
        <CreateScheduledModal
          defaultWhen={createWhen}
          defaultMode={createMode}
          existingSessions={scheduled}
          onClose={() => setCreateOpen(false)}
          onCreated={(sid, mode) => {
            setCreateOpen(false);
            req.reload();
            toast({
              tone: 'success',
              title: mode === 'UNSCHEDULED' ? 'Đã thêm buổi chưa xếp lịch' : 'Đã tạo buổi học mới',
            });
            if (mode === 'SCHEDULED') {
              nav(`/personal/sessions/${sid}/room`);
            }
          }}
        />
      )}
    </div>
  );
};

const DayTimeline: React.FC<{
  date: Date;
  sessions: FlexibleSessionItem[];
  conflictIds: Set<string>;
  dragSessionId: string | null;
  dropHoverKey: string | null;
  onHoverChange: (key: string | null) => void;
  onDropHour: (hour: number) => void;
  onSlotClick: (hour: number) => void;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  onStart: (s: FlexibleSessionItem) => void;
  onClone: (s: FlexibleSessionItem) => void;
  onEditSchedule: (s: FlexibleSessionItem) => void;
}> = ({
  date,
  sessions,
  conflictIds,
  dragSessionId,
  dropHoverKey,
  onHoverChange,
  onDropHour,
  onSlotClick,
  onDragStart,
  onDragEnd,
  onStart,
  onClone,
  onEditSchedule,
}) => {
  const hours = useMemo(() => {
    const base = new Set<number>([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);
    for (const s of sessions) {
      if (s.scheduled_start_at) {
        base.add(new Date(s.scheduled_start_at).getHours());
      }
    }
    return Array.from(base).sort((a, b) => a - b);
  }, [sessions]);

  const dateKey = toLocalDateKey(date);

  return (
    <div className="p-cal-day-wrap">
      {hours.map((h) => {
        const slotKey = `${dateKey}-${h}`;
        const slotItems = sessions.filter((s) => new Date(s.scheduled_start_at!).getHours() === h);
        const isHover = dropHoverKey === slotKey;
        return (
          <div
            key={h}
            onDragOver={(e) => {
              e.preventDefault();
              if (dropHoverKey !== slotKey) onHoverChange(slotKey);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                onHoverChange(null);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              onDropHour(h);
            }}
            className={`p-cal-day-row${isHover ? ' is-drop-over' : ''}`}
          >
            <div className="p-cal-day-row__hour tabular-nums">{pad2(h)}:00</div>
            <div className="p-cal-day-row__slot">
              {slotItems.length === 0 ? (
                <button
                  type="button"
                  className="p-cal-day-row__add"
                  onClick={() => onSlotClick(h)}
                >
                  + Thêm buổi lúc {pad2(h)}:00
                </button>
              ) : (
                slotItems.map((s) => {
                  const hasConflict = conflictIds.has(s.session_id);
                  const variant = getEventVariant(s, hasConflict);
                  const meta = STATUS_META[s.lifecycle_status] || {
                    label: s.lifecycle_status,
                    tone: 'muted' as const,
                    variant: 'cancelled' as const,
                  };
                  return (
                    <div
                      key={s.session_id}
                      draggable
                      onDragStart={() => onDragStart(s.session_id)}
                      onDragEnd={onDragEnd}
                      className={`p-cal-event p-cal-event--${variant} p-cal-day-event${dragSessionId === s.session_id ? ' is-dragging' : ''}`}
                    >
                      <div className="p-cal-day-event__main">
                        <div className="p-cal-event__top" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
                          <span className="p-cal-event__time tabular-nums">
                            {formatTimeRange(s)} ({s.duration_minutes || 60} phút)
                          </span>
                          <Tone tone={hasConflict && s.lifecycle_status === 'SCHEDULED' ? 'warning' : meta.tone}>
                            {hasConflict && s.lifecycle_status === 'SCHEDULED' ? 'Trùng giờ' : meta.label}
                          </Tone>
                          {s.join_code && <CodeChip>{s.join_code}</CodeChip>}
                        </div>
                        <Link
                          to={`/personal/sessions/${s.session_id}/room`}
                          className="p-cal-event__title"
                          style={{ fontSize: 14 }}
                        >
                          {s.title}
                        </Link>
                        <div className="p-cal-event__meta tabular-nums">
                          <span>{s.group_name || 'Độc lập'}</span>
                          <span>·</span>
                          <span>{DELIVERY_LABEL[s.delivery_mode] || s.delivery_mode}</span>
                          <span>·</span>
                          <span>{s.items_count} nội dung</span>
                          {s.participants_count > 0 && (
                            <>
                              <span>·</span>
                              <span>{s.participants_count} học viên</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="p-cal-day-event__actions">
                        <Btn variant="secondary" small onClick={() => onEditSchedule(s)}>
                          Đổi giờ
                        </Btn>
                        <Btn variant="primary" small icon={<IconPlay size={13} />} onClick={() => onStart(s)}>
                          Mở phòng
                        </Btn>
                        <ActionMenu
                          label={`Thao tác khác cho ${s.title}`}
                          items={[
                            {
                              id: 'clone',
                              label: 'Sao chép buổi học',
                              icon: <IconCopy size={14} />,
                              onClick: () => onClone(s),
                            },
                          ]}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

const SessionChip: React.FC<{
  session: FlexibleSessionItem;
  hasConflict: boolean;
  isDragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onReschedule: () => void;
  onStart: () => void;
}> = ({ session, hasConflict, isDragging, onDragStart, onDragEnd, onReschedule, onStart }) => {
  const variant = getEventVariant(session, hasConflict);
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`p-cal-event p-cal-event--${variant}${isDragging ? ' is-dragging' : ''}`}
    >
      <div className="p-cal-event__top">
        <span className="p-cal-event__time tabular-nums">
          {session.scheduled_start_at ? fmtTime(session.scheduled_start_at) : '—'} · {session.duration_minutes || 60}p
        </span>
        {session.lifecycle_status === 'LIVE' && (
          <span className="p-cal-live-dot" title="Đang diễn ra" aria-label="Đang diễn ra" />
        )}
      </div>
      <Link
        to={`/personal/sessions/${session.session_id}/room`}
        className="p-cal-event__title"
        title={session.title}
      >
        {session.title}
      </Link>
      <div className="p-cal-event__meta">
        <span>{DELIVERY_LABEL[session.delivery_mode] || session.delivery_mode}</span>
        {hasConflict && (
          <span style={{ color: 'var(--status-warning)', fontWeight: 700 }}>· Trùng giờ</span>
        )}
      </div>
      <div className="p-cal-event__actions">
        <button type="button" className="p-cal-event__btn" onClick={onReschedule}>
          Đổi giờ
        </button>
        <button type="button" className="p-cal-event__btn p-cal-event__btn--primary" onClick={onStart}>
          Mở phòng
        </button>
      </div>
    </div>
  );
};

const CreateScheduledModal: React.FC<{
  defaultWhen: string;
  defaultMode: 'SCHEDULED' | 'UNSCHEDULED';
  existingSessions: FlexibleSessionItem[];
  onClose: () => void;
  onCreated: (sessionId: string, mode: 'SCHEDULED' | 'UNSCHEDULED') => void;
}> = ({ defaultWhen, defaultMode, existingSessions, onClose, onCreated }) => {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'SCHEDULED' | 'UNSCHEDULED'>(defaultMode);
  const [when, setWhen] = useState(defaultWhen);
  const [duration, setDuration] = useState(60);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('ONLINE');
  const [saving, setSaving] = useState(false);

  const preview = useMemo(() => {
    if (mode !== 'SCHEDULED' || !when) return null;
    const start = new Date(when);
    if (Number.isNaN(start.getTime())) return null;
    const dur = Math.max(15, Number(duration || 60));
    const end = new Date(start.getTime() + dur * 60000);
    return {
      endIso: end.toISOString(),
      overlaps: findOverlaps(start.getTime(), end.getTime(), existingSessions),
    };
  }, [mode, when, duration, existingSessions]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const dur = Math.max(15, Number(duration || 60));
      const start = mode === 'SCHEDULED' && when ? new Date(when) : null;
      const end = start ? new Date(start.getTime() + dur * 60000) : null;
      const res = await personalApi.createSession({
        title: title.trim() || 'Buổi học mới',
        mode,
        scheduled_start_at: start ? start.toISOString() : null,
        scheduled_end_at: end ? end.toISOString() : null,
        duration_minutes: dur,
        delivery_mode: deliveryMode,
      });
      onCreated(res.session.session_id, mode);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được buổi học', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={mode === 'UNSCHEDULED' ? 'Tạo buổi chưa xếp lịch' : 'Tạo buổi học mới'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>
            Hủy
          </Btn>
          <Btn variant="primary" loading={saving} onClick={(e) => void submit(e)}>
            Tạo buổi
          </Btn>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Tên buổi học">
          <input
            className="t-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="vd: TOEIC Reading – Part 5"
            autoFocus
          />
        </Field>
        <Field label="Lịch học" asDiv>
          <SegmentedControl
            size="sm"
            fullWidth
            ariaLabel="Chế độ tạo buổi"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'SCHEDULED', label: 'Có lịch' },
              { value: 'UNSCHEDULED', label: 'Chưa xếp lịch' },
            ]}
          />
        </Field>
        {mode === 'SCHEDULED' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 10 }}>
            <Field label="Thời điểm bắt đầu" required>
              <input
                type="datetime-local"
                className="t-input"
                value={when}
                onChange={(e) => setWhen(e.target.value)}
                required
              />
            </Field>
            <Field label="Thời lượng (phút)">
              <NumberInput
                className="t-input"
                allowDecimal={false}
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value || 0))}
                min={15}
                max={480}
              />
            </Field>
          </div>
        )}
        {mode === 'UNSCHEDULED' && (
          <Field label="Thời lượng dự kiến (phút)">
            <NumberInput
              className="t-input"
              allowDecimal={false}
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value || 0))}
              min={15}
              max={480}
            />
          </Field>
        )}
        <Field label="Hình thức" asDiv>
          <SegmentedControl<DeliveryMode>
            size="sm"
            fullWidth
            ariaLabel="Hình thức buổi học"
            value={deliveryMode}
            onChange={setDeliveryMode}
            options={[
              { value: 'ONLINE', label: 'Trực tuyến' },
              { value: 'OFFLINE', label: 'Trực tiếp' },
              { value: 'HYBRID', label: 'Kết hợp' },
            ]}
          />
        </Field>
        {preview && (
          <div className={`p-cal-preview-box${preview.overlaps.length > 0 ? ' p-cal-preview-box--warn' : ''}`}>
            <div className="tabular-nums">
              Kết thúc dự kiến: <strong>{fmtDateTime(preview.endIso)}</strong>
            </div>
            {preview.overlaps.length > 0 && (
              <div style={{ marginTop: 4, fontWeight: 500 }}>
                Trùng giờ với: {preview.overlaps.map((o) => o.title).join(', ')}
              </div>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
};
