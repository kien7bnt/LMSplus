import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ActionMenu,
  Btn,
  Card,
  CodeChip,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  Field,
  FilterChipBar,
  Loading,
  Modal,
  NumberInput,
  PageHeader,
  ProgressMeter,
  SearchInput,
  SearchableSelect,
  SegmentedControl,
  StatCard,
  Tone,
  ViewModeToggle,
  errMsg,
  fmtDate,
  fmtTime,
  normalizeViText,
  useAsync,
  useToast,
} from '../../teaching/ui';
import {
  IconCalendar,
  IconClock,
  IconCopy,
  IconPlay,
  IconPlus,
  IconVideo,
} from '../../teaching/components/Icons';
import { FlexibleSessionItem, SessionLifecycleStatus, personalApi } from '../api';

type StatusTab = 'ALL' | SessionLifecycleStatus;
type AudienceType = 'INDIVIDUAL' | 'GROUP' | 'WORKSHOP';
type DeliveryMode = 'ONLINE' | 'OFFLINE' | 'HYBRID';

const STATUS_META: Record<
  string,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'muted' }
> = {
  LIVE: { label: 'Đang diễn ra', tone: 'danger' },
  UNSCHEDULED: { label: 'Chưa xếp lịch', tone: 'warning' },
  SCHEDULED: { label: 'Đã lên lịch', tone: 'info' },
  COMPLETED: { label: 'Đã kết thúc', tone: 'success' },
  DRAFT: { label: 'Nháp', tone: 'muted' },
  CANCELLED: { label: 'Đã hủy', tone: 'muted' },
};

const AUDIENCE_LABEL: Record<AudienceType, string> = {
  INDIVIDUAL: '1-1',
  GROUP: 'Nhóm',
  WORKSHOP: 'Workshop',
};

const DELIVERY_LABEL: Record<DeliveryMode, string> = {
  ONLINE: 'Trực tuyến',
  OFFLINE: 'Trực tiếp',
  HYBRID: 'Kết hợp',
};

export const FlexibleSessionsPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') || 'ALL') as StatusTab;

  const [q, setQ] = useState('');
  const [audienceFilter, setAudienceFilter] = useState<'ALL' | AudienceType>('ALL');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [createOpen, setCreateOpen] = useState(false);

  const req = useAsync(() => personalApi.listSessions({}), []);
  const allSessions = req.data?.items || [];

  const setTab = (next: StatusTab) => {
    const p = new URLSearchParams(sp);
    if (next === 'ALL') p.delete('tab');
    else p.set('tab', next);
    setSp(p, { replace: true });
  };

  const counts = useMemo(() => {
    let live = 0;
    let unscheduled = 0;
    let scheduled = 0;
    let completed = 0;
    for (const s of allSessions) {
      if (s.lifecycle_status === 'LIVE') live += 1;
      else if (s.lifecycle_status === 'UNSCHEDULED' || s.lifecycle_status === 'DRAFT') unscheduled += 1;
      else if (s.lifecycle_status === 'SCHEDULED') scheduled += 1;
      else if (s.lifecycle_status === 'COMPLETED') completed += 1;
    }
    return { total: allSessions.length, live, unscheduled, scheduled, completed };
  }, [allSessions]);

  const liveSession = useMemo(
    () => allSessions.find((s) => s.lifecycle_status === 'LIVE') || null,
    [allSessions]
  );

  const filtered = useMemo(() => {
    const nq = normalizeViText(q);
    return allSessions.filter((s) => {
      if (tab === 'UNSCHEDULED') {
        if (s.lifecycle_status !== 'UNSCHEDULED' && s.lifecycle_status !== 'DRAFT') return false;
      } else if (tab !== 'ALL' && s.lifecycle_status !== tab) {
        return false;
      }
      if (audienceFilter !== 'ALL' && s.audience_type !== audienceFilter) return false;
      if (!nq) return true;
      const hay = normalizeViText(
        `${s.title} ${s.join_code || ''} ${s.group_name || ''} ${AUDIENCE_LABEL[s.audience_type] || ''}`
      );
      return nq.split(/\s+/).every((tk) => hay.includes(tk));
    });
  }, [allSessions, tab, audienceFilter, q]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (q.trim()) {
      chips.push({ key: 'q', label: 'Từ khóa', valueLabel: q.trim(), onRemove: () => setQ('') });
    }
    if (audienceFilter !== 'ALL') {
      chips.push({
        key: 'audience',
        label: 'Đối tượng',
        valueLabel: AUDIENCE_LABEL[audienceFilter],
        onRemove: () => setAudienceFilter('ALL'),
      });
    }
    return chips;
  }, [q, audienceFilter]);

  const resetFilters = () => {
    setQ('');
    setAudienceFilter('ALL');
    if (tab !== 'ALL') setTab('ALL');
  };

  const copyJoinCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast({ tone: 'success', title: `Đã sao chép mã tham gia: ${code}` });
    } catch {
      toast({ tone: 'info', title: `Mã tham gia: ${code}` });
    }
  };

  const instantStart = async () => {
    try {
      const res = await personalApi.instantSession({
        idempotency_key: `instant_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      });
      toast({
        tone: 'success',
        title: 'Đã mở buổi học trực tiếp',
        detail: res.session.join_code ? `Mã tham gia: ${res.session.join_code}` : undefined,
      });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi học', detail: errMsg(ex) });
    }
  };

  const cloneSession = async (s: FlexibleSessionItem) => {
    try {
      const res = await personalApi.cloneSession(s.session_id, { copy_items: true, copy_notes: true });
      toast({ tone: 'success', title: 'Đã nhân bản kế hoạch buổi học' });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không sao chép được buổi học', detail: errMsg(ex) });
    }
  };

  const roomActionMeta = (status: SessionLifecycleStatus) => {
    if (status === 'LIVE') return { label: 'Đang dạy', variant: 'primary' as const };
    if (status === 'COMPLETED') return { label: 'Xem lại', variant: 'secondary' as const };
    return { label: 'Mở phòng', variant: 'primary' as const };
  };

  return (
    <div className="t-page">
      <PageHeader
        title="Buổi học linh hoạt"
        subtitle={`Tổng ${counts.total.toLocaleString('vi-VN')} buổi học · ${counts.live} đang diễn ra · ${counts.unscheduled} chưa xếp lịch`}
        actions={
          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            <Btn variant="secondary" icon={<IconPlus size={15} />} onClick={() => setCreateOpen(true)}>
              Chuẩn bị / Lên lịch
            </Btn>
            <Btn variant="primary" icon={<IconPlay size={15} />} onClick={() => void instantStart()}>
              Mở buổi ngay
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
                {liveSession.join_code && (
                  <button
                    type="button"
                    className="p-ses-code-btn"
                    title="Sao chép mã tham gia"
                    onClick={() => void copyJoinCode(liveSession.join_code!)}
                  >
                    <CodeChip>Mã: {liveSession.join_code}</CodeChip>
                  </button>
                )}
              </div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>
                {liveSession.title}
              </div>
              <div className="p-ses-cell-sub tabular-nums">
                {AUDIENCE_LABEL[liveSession.audience_type] || liveSession.audience_type}
                {liveSession.group_name ? ` · ${liveSession.group_name}` : ''}
                {` · ${liveSession.participants_count} học viên · ${liveSession.completed_items_count}/${liveSession.items_count} nội dung`}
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

      {/* KPI Strip phẳng 4 ô */}
      <div className="t-stats" style={{ marginBottom: 16 }}>
        <StatCard
          label="Tổng buổi học"
          value={counts.total}
          hint="Trong không gian cá nhân"
          icon={<ContentTypeSymbol kind="lesson" size="sm" />}
        />
        <StatCard
          label="Đang diễn ra"
          value={counts.live}
          hint={counts.live > 0 ? 'Sẵn sàng vào phòng dạy' : 'Hiện không có buổi live'}
          tone={counts.live > 0 ? 'danger' : 'default'}
          icon={<ContentTypeSymbol kind="quiz" size="sm" />}
        />
        <StatCard
          label="Chưa xếp lịch"
          value={counts.unscheduled}
          hint="Kéo vào lịch khi sẵn sàng"
          tone={counts.unscheduled > 0 ? 'warning' : 'default'}
          icon={<ContentTypeSymbol kind="assignment" size="sm" />}
        />
        <StatCard
          label="Đã lên lịch"
          value={counts.scheduled}
          hint={`${counts.completed} buổi đã kết thúc`}
          icon={<ContentTypeSymbol kind="class" size="sm" />}
        />
      </div>

      {/* Thanh lọc inline gọn gàng */}
      <div className="p-ses-toolbar">
        <SegmentedControl<StatusTab>
          size="sm"
          ariaLabel="Lọc trạng thái buổi học"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'ALL', label: 'Tất cả', count: counts.total },
            { value: 'LIVE', label: 'Đang diễn ra', count: counts.live },
            { value: 'UNSCHEDULED', label: 'Chưa xếp lịch', count: counts.unscheduled },
            { value: 'SCHEDULED', label: 'Đã lên lịch', count: counts.scheduled },
            { value: 'COMPLETED', label: 'Đã kết thúc', count: counts.completed },
          ]}
        />

        <div className="p-ses-toolbar__right">
          <div style={{ width: 228, maxWidth: '100%' }}>
            <SearchInput value={q} onChange={setQ} placeholder="Tìm tên buổi, mã, nhóm..." />
          </div>
          <div style={{ width: 156, maxWidth: '100%' }}>
            <SearchableSelect
              ariaLabel="Lọc theo đối tượng"
              searchable={false}
              value={audienceFilter}
              onChange={(v) => setAudienceFilter(v as 'ALL' | AudienceType)}
              options={[
                { value: 'ALL', label: 'Mọi đối tượng' },
                { value: 'INDIVIDUAL', label: 'Dạy 1-1' },
                { value: 'GROUP', label: 'Nhóm học viên' },
                { value: 'WORKSHOP', label: 'Workshop' },
              ]}
            />
          </div>
          <FilterChipBar chips={activeChips} onResetAll={resetFilters} inline />
          <ViewModeToggle mode={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {req.loading && !req.data ? (
        <Loading rows={5} />
      ) : req.error ? (
        <ErrorState error={req.error} onRetry={req.reload} />
      ) : allSessions.length === 0 ? (
        <EmptyState
          title="Chưa có buổi học nào"
          text="Bạn có thể mở buổi học ngay lập tức hoặc chuẩn bị trước buổi chưa xếp lịch."
          action={
            <Btn variant="primary" icon={<IconPlay size={15} />} onClick={() => void instantStart()}>
              Mở buổi ngay
            </Btn>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không tìm thấy buổi học phù hợp"
          text="Thử thay đổi từ khóa hoặc xóa bộ lọc trạng thái để xem lại tất cả buổi học."
          action={
            <Btn variant="secondary" onClick={resetFilters}>
              Xóa bộ lọc
            </Btn>
          }
        />
      ) : viewMode === 'table' ? (
        <Card padded={false}>
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Buổi học</th>
                  <th style={{ width: 124 }}>Mã tham gia</th>
                  <th style={{ width: 162 }}>Lịch dạy</th>
                  <th className="t-num-col" style={{ width: 118 }}>Nội dung</th>
                  <th className="t-num-col" style={{ width: 88 }}>Học viên</th>
                  <th style={{ width: 132 }}>Trạng thái</th>
                  <th className="t-actions-col" style={{ width: 148 }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const sm = STATUS_META[s.lifecycle_status] || {
                    label: s.lifecycle_status,
                    tone: 'muted' as const,
                  };
                  const cta = roomActionMeta(s.lifecycle_status);
                  return (
                    <tr key={s.session_id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <ContentTypeSymbol kind="lesson" size="sm" />
                          <div style={{ minWidth: 0 }}>
                            <Link to={`/personal/sessions/${s.session_id}/room`} className="p-ses-table-title">
                              {s.title}
                            </Link>
                            <div className="p-ses-cell-sub">
                              {AUDIENCE_LABEL[s.audience_type] || s.audience_type}
                              {s.group_name ? ` · ${s.group_name}` : ''}
                              {` · ${DELIVERY_LABEL[s.delivery_mode] || s.delivery_mode}`}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        {s.join_code ? (
                          <button
                            type="button"
                            className="p-ses-code-btn"
                            title="Bấm để sao chép mã tham gia"
                            onClick={() => void copyJoinCode(s.join_code!)}
                          >
                            <CodeChip>{s.join_code}</CodeChip>
                          </button>
                        ) : (
                          <span className="t-muted">—</span>
                        )}
                      </td>
                      <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                        {s.scheduled_start_at ? (
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)' }}>
                              {fmtTime(s.scheduled_start_at)} · {fmtDate(s.scheduled_start_at)}
                            </div>
                            <div className="p-ses-cell-sub">{s.duration_minutes || 60} phút</div>
                          </div>
                        ) : (
                          <span className="t-muted t-small">Chưa xếp lịch</span>
                        )}
                      </td>
                      <td className="t-num-col tabular-nums">
                        {s.items_count > 0 ? (
                          <ProgressMeter
                            value={s.completed_items_count}
                            total={s.items_count}
                            label={`Hoàn thành ${s.completed_items_count}/${s.items_count} nội dung`}
                          />
                        ) : (
                          <span className="t-muted">0/0</span>
                        )}
                      </td>
                      <td className="t-num-col tabular-nums">{s.participants_count}</td>
                      <td>
                        <Tone tone={sm.tone}>{sm.label}</Tone>
                      </td>
                      <td className="t-actions-col">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Link
                            className={`t-btn t-btn--${cta.variant} t-btn--small`}
                            style={{ whiteSpace: 'nowrap' }}
                            to={`/personal/sessions/${s.session_id}/room`}
                          >
                            {cta.label}
                          </Link>
                          <ActionMenu
                            label={`Thao tác khác cho ${s.title}`}
                            items={[
                              {
                                id: 'clone',
                                label: 'Sao chép kế hoạch',
                                icon: <IconCopy size={14} />,
                                onClick: () => void cloneSession(s),
                              },
                              ...(s.join_code
                                ? [
                                    {
                                      id: 'copy-code',
                                      label: `Sao chép mã (${s.join_code})`,
                                      onClick: () => void copyJoinCode(s.join_code!),
                                    },
                                  ]
                                : []),
                              {
                                id: 'calendar',
                                label: 'Mở trên Lịch dạy',
                                icon: <IconCalendar size={14} />,
                                onClick: () => nav('/personal/calendar'),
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
        </Card>
      ) : (
        <div className="p-cls-grid">
          {filtered.map((s) => {
            const sm = STATUS_META[s.lifecycle_status] || {
              label: s.lifecycle_status,
              tone: 'muted' as const,
            };
            const cta = roomActionMeta(s.lifecycle_status);
            return (
              <article key={s.session_id} className="p-cls-card edu-card-hover">
                <div className="p-cls-card__top">
                  <div className="p-cls-card__identity">
                    <ContentTypeSymbol kind="lesson" size="sm" />
                    <Tone tone={sm.tone}>{sm.label}</Tone>
                    {s.join_code && (
                      <button
                        type="button"
                        className="p-ses-code-btn"
                        title="Bấm để sao chép mã tham gia"
                        onClick={() => void copyJoinCode(s.join_code!)}
                      >
                        <CodeChip>{s.join_code}</CodeChip>
                      </button>
                    )}
                  </div>
                  <ActionMenu
                    label={`Thao tác khác cho ${s.title}`}
                    items={[
                      {
                        id: 'clone',
                        label: 'Sao chép kế hoạch',
                        icon: <IconCopy size={14} />,
                        onClick: () => void cloneSession(s),
                      },
                      {
                        id: 'calendar',
                        label: 'Mở trên Lịch dạy',
                        icon: <IconCalendar size={14} />,
                        onClick: () => nav('/personal/calendar'),
                      },
                    ]}
                  />
                </div>

                <div>
                  <Link
                    to={`/personal/sessions/${s.session_id}/room`}
                    className="p-ses-table-title"
                    style={{ fontSize: 15, display: 'block' }}
                  >
                    {s.title}
                  </Link>
                  <div className="p-ses-cell-sub" style={{ marginTop: 4 }}>
                    {AUDIENCE_LABEL[s.audience_type] || s.audience_type}
                    {s.group_name ? ` · ${s.group_name}` : ''}
                  </div>
                </div>

                <div className="p-cls-card__meta-list">
                  <div className="p-cls-card__meta-row tabular-nums">
                    <IconCalendar size={13} />
                    <span>
                      {s.scheduled_start_at
                        ? `${fmtTime(s.scheduled_start_at)} · ${fmtDate(s.scheduled_start_at)}`
                        : 'Chưa xếp lịch'}
                    </span>
                  </div>
                  <div className="p-cls-card__meta-row tabular-nums">
                    <IconClock size={13} />
                    <span>{s.duration_minutes || 60} phút</span>
                    <span>·</span>
                    <IconVideo size={13} />
                    <span>{DELIVERY_LABEL[s.delivery_mode] || s.delivery_mode}</span>
                  </div>
                </div>

                <div>
                  <div className="p-cls-card__stats tabular-nums" style={{ marginBottom: 4 }}>
                    <span>Tiến độ nội dung</span>
                    <span>{s.participants_count} học viên</span>
                  </div>
                  <ProgressMeter
                    value={s.completed_items_count}
                    total={Math.max(1, s.items_count)}
                    label={`Hoàn thành ${s.completed_items_count}/${s.items_count} nội dung`}
                  />
                </div>

                <div className="p-cls-card__foot">
                  <Btn small variant="secondary" icon={<IconCopy size={13} />} onClick={() => void cloneSession(s)}>
                    Sao chép
                  </Btn>
                  <Link
                    className={`t-btn t-btn--${cta.variant} t-btn--small`}
                    to={`/personal/sessions/${s.session_id}/room`}
                  >
                    {s.lifecycle_status === 'LIVE' && <IconPlay size={12} />} {cta.label}
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {createOpen && (
        <CreateFlexibleSessionModal
          onClose={() => setCreateOpen(false)}
          onCreated={(session) => {
            setCreateOpen(false);
            nav(`/personal/sessions/${session.session_id}/room`);
          }}
        />
      )}
    </div>
  );
};

const CreateFlexibleSessionModal: React.FC<{
  onClose: () => void;
  onCreated: (s: FlexibleSessionItem) => void;
}> = ({ onClose, onCreated }) => {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'UNSCHEDULED' | 'SCHEDULED' | 'LIVE'>('UNSCHEDULED');
  const [audience, setAudience] = useState<AudienceType>('GROUP');
  const [delivery, setDelivery] = useState<DeliveryMode>('ONLINE');
  const [scheduledAt, setScheduledAt] = useState('');
  const [duration, setDuration] = useState('60');
  const [groupId, setGroupId] = useState('');
  const [selectedLessons, setSelectedLessons] = useState<string[]>([]);
  const [lessonQuery, setLessonQuery] = useState('');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const lessonsReq = useAsync(() => personalApi.listLessons({}), []);
  const groupsReq = useAsync(() => personalApi.listGroups(), []);

  const lessons = lessonsReq.data?.items || [];
  const groups = groupsReq.data?.items || [];

  const filteredLessons = useMemo(() => {
    const nq = normalizeViText(lessonQuery);
    if (!nq) return lessons;
    return lessons.filter((l) => normalizeViText(`${l.title} ${l.subject_label || ''}`).includes(nq));
  }, [lessons, lessonQuery]);

  const groupOptions = useMemo(
    () => [
      { value: '', label: 'Không gắn nhóm' },
      ...groups.map((g) => ({ value: g.id, label: g.name, subtitle: `${g.members_count} thành viên` })),
    ],
    [groups]
  );

  const toggleLesson = (id: string) => {
    setSelectedLessons((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await personalApi.createSession({
        title: title.trim() || undefined,
        mode,
        audience_type: audience,
        delivery_mode: delivery,
        scheduled_start_at: mode === 'SCHEDULED' && scheduledAt ? new Date(scheduledAt).toISOString() : null,
        duration_minutes: Math.max(15, Number(duration) || 60),
        student_group_id: groupId || null,
        lesson_ids: selectedLessons,
        meeting_url: meetingUrl.trim(),
      });
      toast({ tone: 'success', title: 'Đã tạo buổi học' });
      onCreated(res.session);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được buổi học', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo buổi học linh hoạt"
      width={680}
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" type="submit" form="flx-create-form" loading={busy}>
            Tạo buổi học
          </Btn>
        </>
      }
    >
      <form id="flx-create-form" onSubmit={(e) => void submit(e)} className="t-form-grid">
        <Field label="Chế độ tạo" wide asDiv>
          <SegmentedControl
            size="sm"
            fullWidth
            ariaLabel="Chế độ tạo buổi học"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'UNSCHEDULED', label: 'Chưa xếp lịch' },
              { value: 'SCHEDULED', label: 'Lên lịch cụ thể' },
              { value: 'LIVE', label: 'Mở dạy ngay' },
            ]}
          />
        </Field>
        <Field label="Tên buổi học" wide>
          <input
            className="t-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: TOEIC Reading — Part 5"
            autoFocus
          />
        </Field>
        {mode === 'SCHEDULED' && (
          <Field label="Ngày giờ bắt đầu" required>
            <input
              className="t-input tabular-nums"
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              required
            />
          </Field>
        )}
        <Field label="Thời lượng (phút)">
          <NumberInput
            className="t-input tabular-nums"
            allowDecimal={false}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            min={15}
            max={480}
          />
        </Field>
        <Field label="Đối tượng" asDiv>
          <SegmentedControl<AudienceType>
            size="sm"
            fullWidth
            ariaLabel="Đối tượng buổi học"
            value={audience}
            onChange={setAudience}
            options={[
              { value: 'INDIVIDUAL', label: '1-1' },
              { value: 'GROUP', label: 'Nhóm' },
              { value: 'WORKSHOP', label: 'Workshop' },
            ]}
          />
        </Field>
        <Field label="Hình thức" asDiv>
          <SegmentedControl<DeliveryMode>
            size="sm"
            fullWidth
            ariaLabel="Hình thức dạy"
            value={delivery}
            onChange={setDelivery}
            options={[
              { value: 'ONLINE', label: 'Trực tuyến' },
              { value: 'OFFLINE', label: 'Trực tiếp' },
              { value: 'HYBRID', label: 'Kết hợp' },
            ]}
          />
        </Field>
        {groups.length > 0 && (
          <Field label="Nhóm học viên (tùy chọn)" wide asDiv>
            <SearchableSelect
              ariaLabel="Chọn nhóm học viên"
              value={groupId}
              onChange={setGroupId}
              options={groupOptions}
              placeholder="Không gắn nhóm"
            />
          </Field>
        )}
        <Field label="Link học trực tuyến (Meet/Zoom)" wide>
          <input
            className="t-input"
            value={meetingUrl}
            onChange={(e) => setMeetingUrl(e.target.value)}
            placeholder="https://meet.google.com/..."
          />
        </Field>
        {lessons.length > 0 && (
          <Field label={`Gắn bài giảng từ thư viện (${selectedLessons.length} đã chọn)`} wide asDiv>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {lessons.length > 4 && (
                <SearchInput
                  value={lessonQuery}
                  onChange={setLessonQuery}
                  placeholder="Tìm bài giảng..."
                  label="Tìm bài giảng trong thư viện"
                />
              )}
              <div className="p-ses-lesson-pick">
                {filteredLessons.length === 0 ? (
                  <div className="t-small t-muted" style={{ padding: '10px 8px', textAlign: 'center' }}>
                    Không tìm thấy bài giảng phù hợp.
                  </div>
                ) : (
                  filteredLessons.map((l) => {
                    const checked = selectedLessons.includes(l.id);
                    return (
                      <label
                        key={l.id}
                        className={`p-ses-lesson-pick__row${checked ? ' is-selected' : ''}`}
                      >
                        <input type="checkbox" checked={checked} onChange={() => toggleLesson(l.id)} />
                        <span style={{ flex: 1, minWidth: 0, fontWeight: checked ? 600 : 400 }}>{l.title}</span>
                        <span className="t-muted t-small tabular-nums">{l.duration_minutes}p</span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          </Field>
        )}
      </form>
    </Modal>
  );
};
