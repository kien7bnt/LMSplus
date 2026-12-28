import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  NumberInput,
  PageHeader,
  SegmentedControl,
  errMsg,
  fmtDate,
  fmtDateTime,
  fmtTime,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { IconCalendar, IconPlay, IconPlus } from '../../teaching/components/Icons';
import { FlexibleSessionItem, personalApi } from '../api';

type CalendarViewMode = 'DAY' | 'WEEK' | 'MONTH' | 'LIST';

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

function hasTimeOverlap(a: FlexibleSessionItem, b: FlexibleSessionItem): boolean {
  if (!a.scheduled_start_at || !b.scheduled_start_at || a.session_id === b.session_id) return false;
  if (a.lifecycle_status === 'CANCELLED' || b.lifecycle_status === 'CANCELLED') return false;
  const aStart = new Date(a.scheduled_start_at).getTime();
  const bStart = new Date(b.scheduled_start_at).getTime();
  if (Number.isNaN(aStart) || Number.isNaN(bStart)) return false;
  const aEnd = a.scheduled_end_at ? new Date(a.scheduled_end_at).getTime() : aStart + (a.duration_minutes || 60) * 60000;
  const bEnd = b.scheduled_end_at ? new Date(b.scheduled_end_at).getTime() : bStart + (b.duration_minutes || 60) * 60000;
  return aStart < bEnd && bStart < aEnd;
}

const WEEKDAYS_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const STATUS_META: Record<string, { label: string; color: string }> = {
  LIVE: { label: 'Đang diễn ra', color: 'var(--status-danger)' },
  SCHEDULED: { label: 'Đã lên lịch', color: 'var(--brand-ink)' },
  UNSCHEDULED: { label: 'Chưa xếp lịch', color: 'var(--status-warning)' },
  COMPLETED: { label: 'Đã kết thúc', color: 'var(--status-success)' },
  CANCELLED: { label: 'Đã hủy', color: 'var(--text-muted)' },
  DRAFT: { label: 'Nháp', color: 'var(--text-muted)' },
};

export const MyCalendarPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [view, setView] = useState<CalendarViewMode>('WEEK');
  const [cursor, setCursor] = useState<Date>(() => new Date());
  const [allWorkspaces, setAllWorkspaces] = useState(false);
  const [dragSessionId, setDragSessionId] = useState<string | null>(null);
  const [dropHoverKey, setDropHoverKey] = useState<string | null>(null);

  const [scheduleTarget, setScheduleTarget] = useState<FlexibleSessionItem | null>(null);
  const [scheduleWhen, setScheduleWhen] = useState('');
  const [scheduleDuration, setScheduleDuration] = useState(60);
  const [savingSchedule, setSavingSchedule] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createWhen, setCreateWhen] = useState('');

  const req = useAsync(
    () => personalApi.listSessions(allWorkspaces ? { all_workspaces: 1 } : {}),
    [allWorkspaces]
  );

  const allSessions = req.data?.items || [];
  const unscheduled = useMemo(
    () => allSessions.filter((s) => s.lifecycle_status === 'UNSCHEDULED' || s.lifecycle_status === 'DRAFT'),
    [allSessions]
  );
  const scheduled = useMemo(
    () =>
      allSessions
        .filter((s) => Boolean(s.scheduled_start_at) && s.lifecycle_status !== 'UNSCHEDULED' && s.lifecycle_status !== 'DRAFT')
        .sort((a, b) => new Date(a.scheduled_start_at!).getTime() - new Date(b.scheduled_start_at!).getTime()),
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

  const shiftCursor = (dir: -1 | 1) => {
    setCursor((prev) => {
      if (view === 'DAY') return addDays(prev, dir);
      if (view === 'WEEK') return addDays(prev, dir * 7);
      if (view === 'MONTH') return new Date(prev.getFullYear(), prev.getMonth() + dir, 1);
      return prev;
    });
  };

  const openScheduleModal = (s: FlexibleSessionItem, defaultDate?: Date) => {
    const base = s.scheduled_start_at ? new Date(s.scheduled_start_at) : defaultDate || new Date();
    if (!s.scheduled_start_at && !defaultDate) {
      base.setMinutes(0, 0, 0);
      base.setHours(base.getHours() + 1);
    }
    setScheduleTarget(s);
    setScheduleWhen(toLocalInputDateTime(base));
    setScheduleDuration(Number(s.duration_minutes || 60));
  };

  const handleDropOnDate = async (date: Date, hour = 19) => {
    setDropHoverKey(null);
    if (!dragSessionId) return;
    const target = allSessions.find((s) => s.session_id === dragSessionId);
    setDragSessionId(null);
    if (!target) return;
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, 0, 0);
    const end = new Date(start.getTime() + Number(target.duration_minutes || 60) * 60000);
    try {
      await personalApi.updateSession(target.session_id, {
        scheduled_start_at: start.toISOString(),
        scheduled_end_at: end.toISOString(),
        duration_minutes: Number(target.duration_minutes || 60),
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

  const openCreateAtSlot = (d: Date, hour = 19) => {
    const slot = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 0, 0);
    setCreateWhen(toLocalInputDateTime(slot));
    setCreateOpen(true);
  };

  const periodTitle = useMemo(() => {
    if (view === 'DAY') return fmtDate(cursor.toISOString());
    if (view === 'WEEK') return `${fmtDate(weekDays[0].toISOString())} – ${fmtDate(weekDays[6].toISOString())}`;
    if (view === 'MONTH') return `Tháng ${cursor.getMonth() + 1}/${cursor.getFullYear()}`;
    return 'Tất cả buổi đã lên lịch';
  }, [view, cursor, weekDays]);

  const todayKey = toLocalDateKey(new Date());

  return (
    <div className="t-page">
      <PageHeader
        title="Lịch giảng dạy cá nhân"
        subtitle={`${periodTitle} · ${scheduled.length} buổi có lịch · ${unscheduled.length} chưa xếp lịch`}
        actions={
          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={allWorkspaces}
                onChange={(e) => setAllWorkspaces(e.target.checked)}
              />
              Gộp lịch mọi không gian
            </label>
            <Btn
              variant="secondary"
              icon={<IconPlus size={15} />}
              onClick={() => openCreateAtSlot(new Date(), new Date().getHours() + 1)}
            >
              Lên lịch buổi
            </Btn>
          </div>
        }
      />

      {conflictIds.size > 0 && (
        <div
          role="alert"
          style={{
            marginBottom: 14,
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--status-warning)',
            background: 'var(--status-warning-bg)',
            color: 'var(--status-warning)',
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          Phát hiện {conflictIds.size} buổi học có khung giờ bị trùng nhau. Vui lòng kiểm tra và điều chỉnh lại thời gian.
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {view !== 'LIST' && (
            <>
              <Btn variant="secondary" small onClick={() => shiftCursor(-1)}>Trước</Btn>
              <Btn variant="secondary" small onClick={() => setCursor(new Date())}>Hôm nay</Btn>
              <Btn variant="secondary" small onClick={() => shiftCursor(1)}>Sau</Btn>
            </>
          )}
          <strong style={{ fontSize: 14, color: 'var(--text-primary)', marginLeft: 4 }}>{periodTitle}</strong>
        </div>

        <SegmentedControl
          size="sm"
          ariaLabel="Chế độ xem lịch"
          value={view}
          onChange={setView}
          options={[
            { value: 'DAY', label: 'Ngày' },
            { value: 'WEEK', label: 'Tuần' },
            { value: 'MONTH', label: 'Tháng' },
            { value: 'LIST', label: 'Danh sách' },
          ]}
        />
      </div>

      {req.loading && !req.data ? (
        <Loading rows={6} />
      ) : req.error ? (
        <ErrorState error={req.error} onRetry={req.reload} />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 290px', gap: 16, alignItems: 'start' }}>
          {/* Main Calendar Area */}
          <div>
            {view === 'DAY' && (
              <Card title={`Lịch ngày ${fmtDate(cursor.toISOString())}`}>
                <DayTimeline
                  date={cursor}
                  sessions={byDateKey.get(toLocalDateKey(cursor)) || []}
                  conflictIds={conflictIds}
                  dropHoverKey={dropHoverKey}
                  onHoverChange={setDropHoverKey}
                  onDropHour={(hour) => void handleDropOnDate(cursor, hour)}
                  onSlotClick={(hour) => openCreateAtSlot(cursor, hour)}
                  onDragStart={setDragSessionId}
                  onStart={startSessionNow}
                  onEditSchedule={openScheduleModal}
                />
              </Card>
            )}

            {view === 'WEEK' && (
              <div style={{ overflowX: 'auto' }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(7, minmax(128px, 1fr))',
                    gap: 8,
                    minWidth: 900,
                  }}
                >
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
                          setDropHoverKey(key);
                        }}
                        onDragLeave={() => setDropHoverKey((k) => (k === key ? null : k))}
                        onDrop={(e) => {
                          e.preventDefault();
                          void handleDropOnDate(d, 19);
                        }}
                        style={{
                          minHeight: 240,
                          border: `1px solid ${isHover || isToday ? 'var(--brand-primary)' : 'var(--border-subtle)'}`,
                          borderRadius: 'var(--radius-md)',
                          background: isHover ? 'var(--brand-tint)' : 'var(--bg-surface)',
                          padding: 8,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6 }}>
                          <div>
                            <div style={{ fontSize: 11, fontWeight: 700, color: isToday ? 'var(--brand-ink)' : 'var(--text-muted)' }}>
                              {WEEKDAYS_VI[idx]}
                            </div>
                            <div style={{ fontSize: 15, fontWeight: 700, color: isToday ? 'var(--brand-ink)' : 'var(--text-primary)' }} className="tabular-nums">
                              {d.getDate()}/{d.getMonth() + 1}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="t-btn t-btn--ghost"
                            aria-label={`Tạo buổi ngày ${fmtDate(d.toISOString())}`}
                            style={{ padding: '2px 6px', fontSize: 12 }}
                            onClick={() => openCreateAtSlot(d, 19)}
                          >
                            +
                          </button>
                        </div>
                        {dayItems.length === 0 ? (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 2px' }}>Trống</div>
                        ) : (
                          dayItems.map((s) => (
                            <SessionChip
                              key={s.session_id}
                              session={s}
                              hasConflict={conflictIds.has(s.session_id)}
                              onDragStart={() => setDragSessionId(s.session_id)}
                              onReschedule={() => openScheduleModal(s)}
                              onStart={() => void startSessionNow(s)}
                            />
                          ))
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {view === 'MONTH' && (
              <div style={{ overflowX: 'auto' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(110px, 1fr))', gap: 4, minWidth: 770 }}>
                  {WEEKDAYS_VI.map((wd) => (
                    <div key={wd} style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', padding: '4px 6px', textAlign: 'center' }}>
                      {wd}
                    </div>
                  ))}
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
                          setDropHoverKey(key);
                        }}
                        onDragLeave={() => setDropHoverKey((k) => (k === key ? null : k))}
                        onDrop={(e) => {
                          e.preventDefault();
                          void handleDropOnDate(d, 19);
                        }}
                        onClick={() => openCreateAtSlot(d, 19)}
                        style={{
                          minHeight: 92,
                          padding: 6,
                          border: `1px solid ${isHover || isToday ? 'var(--brand-primary)' : 'var(--border-subtle)'}`,
                          borderRadius: 'var(--radius-sm)',
                          background: isHover ? 'var(--brand-tint)' : inMonth ? 'var(--bg-surface)' : 'var(--bg-surface-subtle)',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <div style={{ fontSize: 12, fontWeight: isToday ? 700 : 600, color: isToday ? 'var(--brand-ink)' : inMonth ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                          {d.getDate()}
                        </div>
                        {dayItems.slice(0, 3).map((s) => (
                          <Link
                            key={s.session_id}
                            to={`/personal/sessions/${s.session_id}/room`}
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              fontSize: 11,
                              fontWeight: 600,
                              color: conflictIds.has(s.session_id) ? 'var(--status-warning)' : 'var(--brand-ink)',
                              textDecoration: 'none',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              borderLeft: `2px solid ${conflictIds.has(s.session_id) ? 'var(--status-warning)' : (STATUS_META[s.lifecycle_status]?.color || 'var(--brand-primary)')}`,
                              paddingLeft: 5,
                            }}
                          >
                            {fmtTime(s.scheduled_start_at!)} {s.title}
                          </Link>
                        ))}
                        {dayItems.length > 3 && (
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>+{dayItems.length - 3} buổi nữa</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {view === 'LIST' && (
              <Card title="Danh sách buổi đã lên lịch">
                {scheduled.length === 0 ? (
                  <EmptyState
                    title="Chưa có buổi học có lịch"
                    text="Hãy kéo buổi chưa xếp lịch vào ngày mong muốn hoặc nhấn Lên lịch buổi."
                    action={<Btn variant="primary" onClick={() => openCreateAtSlot(new Date(), 19)}>Lên lịch buổi</Btn>}
                  />
                ) : (
                  <div className="t-table-wrap">
                    <table className="t-table">
                      <thead>
                        <tr>
                          <th>Thời gian</th>
                          <th>Tên buổi học</th>
                          <th>Trạng thái</th>
                          <th>Nội dung</th>
                          <th style={{ textAlign: 'right' }}>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {scheduled.map((s) => {
                          const meta = STATUS_META[s.lifecycle_status] || { label: s.lifecycle_status, color: 'var(--text-muted)' };
                          const conflict = conflictIds.has(s.session_id);
                          return (
                            <tr key={s.session_id}>
                              <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                                <strong>{fmtDateTime(s.scheduled_start_at!)}</strong>
                                <div className="t-sub t-small">{s.duration_minutes || 60} phút</div>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600 }}>{s.title}</div>
                                <div className="t-sub t-small">
                                  {s.group_name ? s.group_name : 'Độc lập'}
                                  {conflict && <span style={{ color: 'var(--status-warning)', fontWeight: 600 }}> · Trùng giờ</span>}
                                </div>
                              </td>
                              <td>
                                <span style={{ fontSize: 12, fontWeight: 600, color: meta.color }}>{meta.label}</span>
                              </td>
                              <td className="tabular-nums">{s.items_count} mục</td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', gap: 6 }}>
                                  <Btn variant="secondary" small onClick={() => openScheduleModal(s)}>Đổi giờ</Btn>
                                  <Btn variant="secondary" small onClick={() => void cloneSession(s)}>Sao chép</Btn>
                                  <Btn variant="primary" small onClick={() => void startSessionNow(s)}>Mở dạy</Btn>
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

          {/* Unscheduled Tray */}
          <Card title={`Chưa xếp lịch (${unscheduled.length})`}>
            {unscheduled.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Không có buổi nào chờ xếp lịch. Bạn có thể chuẩn bị bài giảng và tạo buổi chưa xếp lịch để kéo vào lịch sau.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Kéo thả buổi vào khung ngày trên lịch để xếp giờ nhanh.
                </div>
                {unscheduled.map((s) => (
                  <div
                    key={s.session_id}
                    draggable
                    onDragStart={() => setDragSessionId(s.session_id)}
                    onDragEnd={() => {
                      setDragSessionId(null);
                      setDropHoverKey(null);
                    }}
                    style={{
                      padding: 10,
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-surface)',
                      cursor: 'grab',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{s.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }} className="tabular-nums">
                      {s.items_count} nội dung · ~{s.planned_duration_minutes || s.duration_minutes || 60} phút
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <Btn variant="secondary" small icon={<IconCalendar size={13} />} onClick={() => openScheduleModal(s)}>
                        Xếp giờ
                      </Btn>
                      <Btn variant="primary" small icon={<IconPlay size={13} />} onClick={() => void startSessionNow(s)}>
                        Dạy ngay
                      </Btn>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Reschedule Modal */}
      {scheduleTarget && (
        <Modal
          title={`Xếp lịch: ${scheduleTarget.title}`}
          onClose={() => setScheduleTarget(null)}
          footer={
            <>
              <Btn variant="secondary" onClick={() => setScheduleTarget(null)}>Hủy</Btn>
              <Btn variant="primary" loading={savingSchedule} onClick={(e) => void confirmSchedule(e)}>Lưu lịch</Btn>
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
                value={scheduleDuration}
                onChange={(val) => setScheduleDuration(Math.max(15, Number(val || 60)))}
                min={15}
                max={480}
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* Create Scheduled Session Modal */}
      {createOpen && (
        <CreateScheduledModal
          defaultWhen={createWhen}
          onClose={() => setCreateOpen(false)}
          onCreated={(sid) => {
            setCreateOpen(false);
            req.reload();
            toast({ tone: 'success', title: 'Đã tạo buổi học mới' });
            nav(`/personal/sessions/${sid}/room`);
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
  dropHoverKey: string | null;
  onHoverChange: (key: string | null) => void;
  onDropHour: (hour: number) => void;
  onSlotClick: (hour: number) => void;
  onDragStart: (id: string) => void;
  onStart: (s: FlexibleSessionItem) => void;
  onEditSchedule: (s: FlexibleSessionItem) => void;
}> = ({ date, sessions, conflictIds, dropHoverKey, onHoverChange, onDropHour, onSlotClick, onDragStart, onStart, onEditSchedule }) => {
  const hours = [7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 18, 19, 20, 21];
  const dateKey = toLocalDateKey(date);
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {hours.map((h) => {
        const slotKey = `${dateKey}-${h}`;
        const slotItems = sessions.filter((s) => new Date(s.scheduled_start_at!).getHours() === h);
        const isHover = dropHoverKey === slotKey;
        return (
          <div
            key={h}
            onDragOver={(e) => {
              e.preventDefault();
              onHoverChange(slotKey);
            }}
            onDragLeave={() => onHoverChange(null)}
            onDrop={(e) => {
              e.preventDefault();
              onDropHour(h);
            }}
            style={{
              display: 'grid',
              gridTemplateColumns: '64px 1fr',
              gap: 10,
              minHeight: 54,
              padding: '6px 4px',
              borderBottom: '1px solid var(--border-subtle)',
              background: isHover ? 'var(--brand-tint)' : 'transparent',
            }}
          >
            <div className="tabular-nums" style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', paddingTop: 4 }}>
              {pad2(h)}:00
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {slotItems.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onSlotClick(h)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    textAlign: 'left',
                    color: 'var(--text-muted)',
                    fontSize: 12,
                    cursor: 'pointer',
                    padding: '4px 0',
                  }}
                >
                  + Thêm buổi lúc {pad2(h)}:00
                </button>
              ) : (
                slotItems.map((s) => (
                  <SessionChip
                    key={s.session_id}
                    session={s}
                    hasConflict={conflictIds.has(s.session_id)}
                    onDragStart={() => onDragStart(s.session_id)}
                    onReschedule={() => onEditSchedule(s)}
                    onStart={() => onStart(s)}
                  />
                ))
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
  onDragStart: () => void;
  onReschedule: () => void;
  onStart: () => void;
}> = ({ session, hasConflict, onDragStart, onReschedule, onStart }) => {
  const meta = STATUS_META[session.lifecycle_status] || { label: session.lifecycle_status, color: 'var(--brand-primary)' };
  return (
    <div
      draggable
      onDragStart={onDragStart}
      style={{
        padding: 8,
        borderRadius: 'var(--radius-sm)',
        border: `1px solid ${hasConflict ? 'var(--status-warning)' : 'var(--border-subtle)'}`,
        borderLeft: `3px solid ${hasConflict ? 'var(--status-warning)' : meta.color}`,
        background: hasConflict ? 'var(--status-warning-bg)' : 'var(--bg-surface-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        cursor: 'grab',
      }}
    >
      <div style={{ fontSize: 11, fontWeight: 700, color: hasConflict ? 'var(--status-warning)' : meta.color }} className="tabular-nums">
        {session.scheduled_start_at ? fmtTime(session.scheduled_start_at) : '—'} · {session.duration_minutes || 60}p
        {hasConflict ? ' · Trùng giờ' : ''}
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.3 }}>{session.title}</div>
      <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>
        <button type="button" className="t-btn t-btn--ghost" style={{ padding: '2px 6px', fontSize: 11 }} onClick={onReschedule}>
          Đổi giờ
        </button>
        <button type="button" className="t-btn t-btn--ghost" style={{ padding: '2px 6px', fontSize: 11, color: 'var(--brand-ink)' }} onClick={onStart}>
          Mở phòng
        </button>
      </div>
    </div>
  );
};

const CreateScheduledModal: React.FC<{
  defaultWhen: string;
  onClose: () => void;
  onCreated: (sessionId: string) => void;
}> = ({ defaultWhen, onClose, onCreated }) => {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'SCHEDULED' | 'UNSCHEDULED'>('SCHEDULED');
  const [when, setWhen] = useState(defaultWhen);
  const [duration, setDuration] = useState(60);
  const [deliveryMode, setDeliveryMode] = useState<'ONLINE' | 'OFFLINE' | 'HYBRID'>('ONLINE');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const start = mode === 'SCHEDULED' && when ? new Date(when) : null;
      const end = start ? new Date(start.getTime() + Math.max(15, Number(duration || 60)) * 60000) : null;
      const res = await personalApi.createSession({
        title: title.trim() || 'Buổi học mới',
        mode,
        scheduled_start_at: start ? start.toISOString() : null,
        scheduled_end_at: end ? end.toISOString() : null,
        duration_minutes: Math.max(15, Number(duration || 60)),
        delivery_mode: deliveryMode,
      });
      onCreated(res.session.session_id);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được buổi học', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Tạo buổi học mới"
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>Hủy</Btn>
          <Btn variant="primary" loading={saving} onClick={(e) => void submit(e)}>Tạo buổi</Btn>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Field label="Tên buổi học">
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="vd: TOEIC Reading – Part 5" />
        </Field>
        <SegmentedControl
          size="sm"
          ariaLabel="Chế độ tạo buổi"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'SCHEDULED', label: 'Có lịch' },
            { value: 'UNSCHEDULED', label: 'Chưa xếp lịch' },
          ]}
        />
        {mode === 'SCHEDULED' && (
          <Field label="Thời điểm bắt đầu" required>
            <input type="datetime-local" className="t-input" value={when} onChange={(e) => setWhen(e.target.value)} required />
          </Field>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="Thời lượng (phút)">
            <NumberInput className="t-input" value={duration} onChange={(v) => setDuration(Math.max(15, Number(v || 60)))} min={15} max={480} />
          </Field>
          <Field label="Hình thức">
            <select className="t-input" value={deliveryMode} onChange={(e) => setDeliveryMode(e.target.value as 'ONLINE' | 'OFFLINE' | 'HYBRID')}>
              <option value="ONLINE">Trực tuyến</option>
              <option value="OFFLINE">Trực tiếp</option>
              <option value="HYBRID">Kết hợp</option>
            </select>
          </Field>
        </div>
      </form>
    </Modal>
  );
};
