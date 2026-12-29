import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ActionMenu,
  Btn,
  Card,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  Field,
  FilterChipBar,
  Loading,
  Modal,
  PageHeader,
  ProgressMeter,
  SearchInput,
  SearchableSelect,
  SegmentedControl,
  SlideOverDrawer,
  StatCard,
  Tone,
  ViewModeToggle,
  errMsg,
  fmtDateTime,
  normalizeViText,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { IconPlay, IconPlus } from '../../teaching/components/Icons';
import { PersonalStudentItem, personalApi } from '../api';

type StudentFilter = 'ALL' | 'ATTENTION' | 'NO_DATA' | 'IN_GROUP';
type StudentSort = 'NAME_ASC' | 'ACC_ASC' | 'ACC_DESC' | 'SESSIONS_DESC';
type ProfileTab = 'overview' | 'sessions' | 'assignments' | 'skills' | 'notes';

function getInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function accuracyTone(pct: number | null): 'danger' | 'warning' | 'success' | 'muted' {
  if (pct === null) return 'muted';
  if (pct < 50) return 'danger';
  if (pct < 65) return 'warning';
  return 'success';
}

function avatarToneClass(pct: number | null): string {
  if (pct !== null && pct < 50) return ' p-stu-avatar--danger';
  if (pct !== null && pct < 65) return ' p-stu-avatar--warn';
  return '';
}

const ATTENDANCE_LABEL: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'muted' }> = {
  PRESENT: { label: 'Có mặt', tone: 'success' },
  LATE: { label: 'Đi muộn', tone: 'warning' },
  ABSENT: { label: 'Vắng mặt', tone: 'danger' },
  EXCUSED: { label: 'Có phép', tone: 'info' },
  NOT_MARKED: { label: 'Chưa điểm danh', tone: 'muted' },
};

const SESSION_LIFECYCLE_LABEL: Record<string, string> = {
  LIVE: 'Đang diễn ra',
  SCHEDULED: 'Đã lên lịch',
  UNSCHEDULED: 'Chưa xếp lịch',
  COMPLETED: 'Đã kết thúc',
  CANCELLED: 'Đã hủy',
  DRAFT: 'Nháp',
};

export const PersonalStudentsPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const selectedId = sp.get('student_id') || null;

  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<StudentFilter>('ALL');
  const [sortBy, setSortBy] = useState<StudentSort>('NAME_ASC');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [addOpen, setAddOpen] = useState(false);
  const [profileTab, setProfileTab] = useState<ProfileTab>('overview');

  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const req = useAsync(() => personalApi.listStudents({}), []);
  const detailReq = useAsync(
    () => (selectedId ? personalApi.getStudent(selectedId) : Promise.resolve(null)),
    [selectedId]
  );

  useEffect(() => {
    setNoteDraft(detailReq.data?.student.private_notes || '');
  }, [detailReq.data?.student.id, detailReq.data?.student.private_notes]);

  const allStudents = req.data?.items || [];

  const openStudent = (id: string, tab: ProfileTab = 'overview') => {
    const next = new URLSearchParams(sp);
    next.set('student_id', id);
    setSp(next, { replace: true });
    setProfileTab(tab);
  };

  const closeStudent = () => {
    const next = new URLSearchParams(sp);
    next.delete('student_id');
    setSp(next, { replace: true });
  };

  const stats = useMemo(() => {
    let attention = 0;
    let good = 0;
    let withData = 0;
    let noData = 0;
    let inGroup = 0;
    for (const s of allStudents) {
      if (s.groups_count > 0) inGroup += 1;
      if (s.avg_accuracy_pct === null) {
        noData += 1;
      } else {
        withData += 1;
        if (s.avg_accuracy_pct < 65) attention += 1;
        else good += 1;
      }
    }
    return { total: allStudents.length, attention, good, withData, noData, inGroup };
  }, [allStudents]);

  const filtered = useMemo(() => {
    const nq = normalizeViText(q);
    const list = allStudents.filter((s) => {
      if (filter === 'ATTENTION' && !(s.avg_accuracy_pct !== null && s.avg_accuracy_pct < 65)) return false;
      if (filter === 'NO_DATA' && s.avg_accuracy_pct !== null) return false;
      if (filter === 'IN_GROUP' && s.groups_count <= 0) return false;
      if (!nq) return true;
      const hay = normalizeViText(
        `${s.display_name} ${s.email || ''} ${s.phone || ''} ${(s.tags || []).join(' ')}`
      );
      return nq.split(/\s+/).every((tk) => hay.includes(tk));
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'ACC_ASC') {
        const av = a.avg_accuracy_pct === null ? 999 : a.avg_accuracy_pct;
        const bv = b.avg_accuracy_pct === null ? 999 : b.avg_accuracy_pct;
        return av - bv || a.display_name.localeCompare(b.display_name, 'vi');
      }
      if (sortBy === 'ACC_DESC') {
        const av = a.avg_accuracy_pct === null ? -1 : a.avg_accuracy_pct;
        const bv = b.avg_accuracy_pct === null ? -1 : b.avg_accuracy_pct;
        return bv - av || a.display_name.localeCompare(b.display_name, 'vi');
      }
      if (sortBy === 'SESSIONS_DESC') {
        return (b.sessions_count || 0) - (a.sessions_count || 0) || a.display_name.localeCompare(b.display_name, 'vi');
      }
      return a.display_name.localeCompare(b.display_name, 'vi');
    });
    return sorted;
  }, [allStudents, filter, q, sortBy]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (q.trim()) chips.push({ key: 'q', label: 'Từ khóa', valueLabel: q.trim(), onRemove: () => setQ('') });
    if (filter !== 'ALL') {
      const lbl = filter === 'ATTENTION' ? 'Cần quan tâm' : filter === 'NO_DATA' ? 'Chưa có điểm' : 'Đã vào nhóm';
      chips.push({ key: 'filter', label: 'Lọc', valueLabel: lbl, onRemove: () => setFilter('ALL') });
    }
    return chips;
  }, [q, filter]);

  const resetFilters = () => {
    setQ('');
    setFilter('ALL');
    setSortBy('NAME_ASC');
  };

  const startOneOnOne = async (st: PersonalStudentItem) => {
    try {
      const res = await personalApi.instantSession({
        title: `Buổi 1-1: ${st.display_name}`,
        audience_type: 'INDIVIDUAL',
        student_ids: st.student_id ? [st.student_id] : [],
      });
      toast({ tone: 'success', title: `Đã mở buổi 1-1 với ${st.display_name}` });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi 1-1', detail: errMsg(ex) });
    }
  };

  const savePrivateNotes = async () => {
    if (!selectedId) return;
    setSavingNote(true);
    try {
      await personalApi.updateStudent(selectedId, { private_notes: noteDraft });
      toast({ tone: 'success', title: 'Đã lưu ghi chú riêng' });
      detailReq.reload();
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được ghi chú', detail: errMsg(ex) });
    } finally {
      setSavingNote(false);
    }
  };

  const activeStudent = detailReq.data?.student;

  return (
    <div className="t-page">
      <PageHeader
        title="Học viên của tôi"
        subtitle={`Tổng ${stats.total.toLocaleString('vi-VN')} học viên · ${stats.attention} cần quan tâm · ${stats.withData} đã có dữ liệu luyện tập`}
        actions={
          <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setAddOpen(true)}>
            Thêm học viên
          </Btn>
        }
      />

      {/* KPI Strip phẳng 4 ô */}
      <div className="t-stats" style={{ marginBottom: 16 }}>
        <StatCard
          label="Tổng học viên"
          value={stats.total}
          hint="Trong không gian cá nhân"
          icon={<ContentTypeSymbol kind="cohort" size="sm" />}
        />
        <StatCard
          label="Cần quan tâm"
          value={stats.attention}
          hint="Độ chính xác dưới 65%"
          tone={stats.attention > 0 ? 'warning' : 'default'}
          icon={<ContentTypeSymbol kind="quiz" size="sm" />}
        />
        <StatCard
          label="Đạt tốt (≥ 65%)"
          value={stats.good}
          hint="Học viên tiến độ ổn định"
          tone={stats.good > 0 ? 'success' : 'default'}
          icon={<ContentTypeSymbol kind="class" size="sm" />}
        />
        <StatCard
          label="Đã có dữ liệu"
          value={stats.withData}
          hint={`${stats.noData} học viên chưa làm bài`}
          icon={<ContentTypeSymbol kind="lesson" size="sm" />}
        />
      </div>

      {/* Thanh lọc & sắp xếp inline gọn gàng */}
      <div className="p-stu-toolbar">
        <SegmentedControl<StudentFilter>
          size="sm"
          ariaLabel="Lọc nhanh học viên"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'ALL', label: 'Tất cả', count: stats.total },
            { value: 'ATTENTION', label: 'Cần quan tâm', count: stats.attention },
            { value: 'NO_DATA', label: 'Chưa có điểm', count: stats.noData },
            { value: 'IN_GROUP', label: 'Đã vào nhóm', count: stats.inGroup },
          ]}
        />

        <div className="p-stu-toolbar__right">
          <div style={{ width: 244, maxWidth: '100%' }}>
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Tìm tên, email, SĐT, thẻ…"
              label="Tìm học viên"
            />
          </div>
          <div style={{ width: 178, maxWidth: '100%' }}>
            <SearchableSelect
              ariaLabel="Sắp xếp học viên"
              searchable={false}
              value={sortBy}
              onChange={(v) => setSortBy(v as StudentSort)}
              options={[
                { value: 'NAME_ASC', label: 'Tên A → Z' },
                { value: 'ACC_ASC', label: 'Chính xác thấp → cao' },
                { value: 'ACC_DESC', label: 'Chính xác cao → thấp' },
                { value: 'SESSIONS_DESC', label: 'Số buổi nhiều nhất' },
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
      ) : allStudents.length === 0 ? (
        <EmptyState
          title="Chưa có học viên nào"
          text="Thêm học viên cá nhân để quản lý buổi dạy 1-1, giao bài và theo dõi tiến độ riêng."
          action={
            <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setAddOpen(true)}>
              Thêm học viên đầu tiên
            </Btn>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không tìm thấy học viên phù hợp"
          text="Thử thay đổi từ khóa hoặc xóa bộ lọc đang áp dụng để xem lại danh sách."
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
                  <th>Học viên</th>
                  <th style={{ width: 240 }}>Liên hệ</th>
                  <th className="t-num-col" style={{ width: 88 }}>Nhóm</th>
                  <th className="t-num-col" style={{ width: 92 }}>Buổi học</th>
                  <th style={{ width: 184 }}>Độ chính xác</th>
                  <th className="t-actions-col" style={{ width: 148 }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((st) => {
                  const tone = accuracyTone(st.avg_accuracy_pct);
                  return (
                    <tr
                      key={st.id}
                      style={{ background: selectedId === st.id ? 'var(--bg-selected)' : undefined }}
                    >
                      <td>
                        <div className="p-stu-name-cell">
                          <span className={`p-stu-avatar${avatarToneClass(st.avg_accuracy_pct)}`} aria-hidden="true">
                            {getInitials(st.display_name)}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <button
                              type="button"
                              className="p-stu-name-btn"
                              onClick={() => openStudent(st.id)}
                            >
                              {st.display_name}
                            </button>
                            {st.tags && st.tags.length > 0 && (
                              <div className="p-stu-tags">
                                {st.tags.slice(0, 3).map((tag) => (
                                  <span key={tag} className="p-stu-tag">{tag}</span>
                                ))}
                                {st.tags.length > 3 && (
                                  <span className="p-stu-tag">+{st.tags.length - 3}</span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="t-small" style={{ color: 'var(--text-secondary)' }}>
                          {st.email || <span className="t-muted">Chưa có email</span>}
                        </div>
                        {st.phone && (
                          <div className="t-small t-muted tabular-nums" style={{ marginTop: 2 }}>
                            {st.phone}
                          </div>
                        )}
                      </td>
                      <td className="t-num-col tabular-nums">{st.groups_count}</td>
                      <td className="t-num-col tabular-nums">{st.sessions_count}</td>
                      <td>
                        {st.avg_accuracy_pct !== null ? (
                          <div className="p-stu-acc-cell">
                            <div style={{ flex: 1, minWidth: 72 }}>
                              <ProgressMeter
                                value={st.avg_accuracy_pct}
                                label={`Độ chính xác ${st.avg_accuracy_pct}%`}
                              />
                            </div>
                            <Tone tone={tone}>
                              {st.avg_accuracy_pct < 65 ? 'Cần chú ý' : 'Tốt'}
                            </Tone>
                          </div>
                        ) : (
                          <span className="t-small t-muted">Chưa có dữ liệu</span>
                        )}
                      </td>
                      <td className="t-actions-col">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Btn
                            small
                            variant="secondary"
                            icon={<IconPlay size={12} />}
                            onClick={() => void startOneOnOne(st)}
                          >
                            Dạy 1-1
                          </Btn>
                          <ActionMenu
                            label={`Thao tác cho ${st.display_name}`}
                            items={[
                              {
                                id: 'profile',
                                label: 'Xem hồ sơ',
                                onClick: () => openStudent(st.id, 'overview'),
                              },
                              {
                                id: 'skills',
                                label: 'Xem năng lực',
                                onClick: () => openStudent(st.id, 'skills'),
                              },
                              {
                                id: 'notes',
                                label: 'Ghi chú riêng',
                                onClick: () => openStudent(st.id, 'notes'),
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
          {filtered.map((st) => {
            const tone = accuracyTone(st.avg_accuracy_pct);
            return (
              <article key={st.id} className="p-cls-card edu-card-hover">
                <div className="p-cls-card__top">
                  <div className="p-stu-name-cell">
                    <span className={`p-stu-avatar${avatarToneClass(st.avg_accuracy_pct)}`} aria-hidden="true">
                      {getInitials(st.display_name)}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <button
                        type="button"
                        className="p-stu-name-btn"
                        style={{ fontSize: 14.5 }}
                        onClick={() => openStudent(st.id)}
                      >
                        {st.display_name}
                      </button>
                      <div className="t-small t-muted">
                        {st.email || st.phone || 'Chưa cập nhật liên hệ'}
                      </div>
                    </div>
                  </div>
                  <ActionMenu
                    label={`Thao tác cho ${st.display_name}`}
                    items={[
                      { id: 'profile', label: 'Xem hồ sơ', onClick: () => openStudent(st.id, 'overview') },
                      { id: 'notes', label: 'Ghi chú riêng', onClick: () => openStudent(st.id, 'notes') },
                    ]}
                  />
                </div>

                {st.tags && st.tags.length > 0 && (
                  <div className="p-stu-tags">
                    {st.tags.map((tag) => (
                      <span key={tag} className="p-stu-tag">{tag}</span>
                    ))}
                  </div>
                )}

                <div>
                  <div className="p-cls-card__stats tabular-nums" style={{ marginBottom: 4 }}>
                    <span>{st.sessions_count} buổi học · {st.groups_count} nhóm</span>
                    {st.avg_accuracy_pct !== null && (
                      <Tone tone={tone}>{st.avg_accuracy_pct < 65 ? 'Cần chú ý' : 'Tốt'}</Tone>
                    )}
                  </div>
                  {st.avg_accuracy_pct !== null ? (
                    <ProgressMeter value={st.avg_accuracy_pct} label={`Độ chính xác ${st.avg_accuracy_pct}%`} />
                  ) : (
                    <div className="t-small t-muted">Chưa có dữ liệu luyện tập</div>
                  )}
                </div>

                <div className="p-cls-card__foot">
                  <Btn small variant="secondary" onClick={() => openStudent(st.id)}>
                    Hồ sơ
                  </Btn>
                  <Btn small variant="secondary" icon={<IconPlay size={12} />} onClick={() => void startOneOnOne(st)}>
                    Dạy 1-1
                  </Btn>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* SlideOverDrawer hồ sơ học viên */}
      {selectedId && (
        <SlideOverDrawer
          title={activeStudent?.display_name || 'Hồ sơ học viên'}
          subtitle={
            activeStudent ? (
              <span>
                {activeStudent.email || activeStudent.phone || 'Chưa cập nhật liên hệ'}
              </span>
            ) : undefined
          }
          width={580}
          onClose={closeStudent}
          footer={
            activeStudent ? (
              <>
                <Btn variant="secondary" onClick={closeStudent}>
                  Đóng
                </Btn>
                <Btn
                  variant="primary"
                  icon={<IconPlay size={14} />}
                  onClick={() => void startOneOnOne(activeStudent)}
                >
                  Mở buổi 1-1
                </Btn>
              </>
            ) : undefined
          }
        >
          {detailReq.loading && !detailReq.data ? (
            <Loading rows={4} />
          ) : detailReq.error ? (
            <ErrorState error={detailReq.error} onRetry={detailReq.reload} />
          ) : detailReq.data && activeStudent ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <SegmentedControl<ProfileTab>
                size="sm"
                fullWidth
                ariaLabel="Tab hồ sơ học viên"
                value={profileTab}
                onChange={setProfileTab}
                options={[
                  { value: 'overview', label: 'Tổng quan' },
                  { value: 'sessions', label: 'Buổi học', count: detailReq.data.sessions.length },
                  { value: 'assignments', label: 'Bài giao', count: detailReq.data.assignments.length },
                  { value: 'skills', label: 'Năng lực', count: detailReq.data.skills.length },
                  { value: 'notes', label: 'Ghi chú' },
                ]}
              />

              {profileTab === 'overview' && (
                <dl className="p-cls-info-grid">
                  <div className="p-cls-info-item">
                    <dt>Email</dt>
                    <dd>{activeStudent.email || '—'}</dd>
                  </div>
                  <div className="p-cls-info-item">
                    <dt>Số điện thoại</dt>
                    <dd className="tabular-nums">{activeStudent.phone || '—'}</dd>
                  </div>
                  <div className="p-cls-info-item">
                    <dt>Độ chính xác TB</dt>
                    <dd>
                      {activeStudent.avg_accuracy_pct !== null ? (
                        <Tone tone={accuracyTone(activeStudent.avg_accuracy_pct)}>
                          {activeStudent.avg_accuracy_pct}%
                        </Tone>
                      ) : (
                        'Chưa có dữ liệu'
                      )}
                    </dd>
                  </div>
                  <div className="p-cls-info-item">
                    <dt>Tài khoản liên kết</dt>
                    <dd>
                      <Tone tone={activeStudent.student_id ? 'success' : 'muted'}>
                        {activeStudent.student_id ? 'Đã liên kết' : 'Chưa liên kết'}
                      </Tone>
                    </dd>
                  </div>
                  <div className="p-cls-info-item p-cls-info-item--wide">
                    <dt>Nhóm đang tham gia</dt>
                    <dd>
                      {detailReq.data.groups.length > 0
                        ? detailReq.data.groups.map((g) => g.name).join(', ')
                        : 'Chưa tham gia nhóm nào'}
                    </dd>
                  </div>
                  {activeStudent.tags && activeStudent.tags.length > 0 && (
                    <div className="p-cls-info-item p-cls-info-item--wide">
                      <dt>Thẻ phân loại</dt>
                      <dd>
                        <div className="p-stu-tags">
                          {activeStudent.tags.map((tag) => (
                            <span key={tag} className="p-stu-tag">{tag}</span>
                          ))}
                        </div>
                      </dd>
                    </div>
                  )}
                </dl>
              )}

              {profileTab === 'sessions' && (
                detailReq.data.sessions.length === 0 ? (
                  <EmptyState
                    title="Chưa có lịch sử buổi học"
                    text="Mở buổi dạy 1-1 hoặc thêm học viên vào nhóm để bắt đầu theo dõi chuyên cần."
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {detailReq.data.sessions.map((s) => {
                      const att = ATTENDANCE_LABEL[s.attendance_status] || {
                        label: s.attendance_status,
                        tone: 'muted' as const,
                      };
                      return (
                        <div key={s.session_id} className="p-cls-drawer-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 13.5 }}>{s.session_title}</strong>
                              <Tone tone={att.tone}>{att.label}</Tone>
                            </div>
                            <div className="t-small t-muted tabular-nums" style={{ marginTop: 3 }}>
                              {s.scheduled_start_at
                                ? fmtDateTime(s.scheduled_start_at)
                                : s.actual_start_at
                                  ? fmtDateTime(s.actual_start_at)
                                  : SESSION_LIFECYCLE_LABEL[s.lifecycle_status] || s.lifecycle_status}
                            </div>
                          </div>
                          <Btn
                            small
                            variant="secondary"
                            onClick={() => nav(`/personal/sessions/${s.session_id}/room`)}
                          >
                            Mở phòng
                          </Btn>
                        </div>
                      );
                    })}
                  </div>
                )
              )}

              {profileTab === 'assignments' && (
                detailReq.data.assignments.length === 0 ? (
                  <EmptyState
                    title="Chưa có bài giao trực tiếp"
                    text="Chưa có bài tập nào được giao riêng cho học viên này."
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {detailReq.data.assignments.map((a) => (
                      <div key={a.id} className="p-cls-drawer-row">
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ fontSize: 13.5 }}>{a.title}</strong>
                          <div className="t-small t-muted tabular-nums" style={{ marginTop: 3 }}>
                            {a.due_at ? `Hạn: ${fmtDateTime(a.due_at)}` : 'Không giới hạn hạn nộp'}
                          </div>
                        </div>
                        <Tone tone={a.status === 'COMPLETED' ? 'success' : 'info'}>
                          {a.status === 'COMPLETED' ? 'Đã hoàn thành' : 'Đang giao'}
                        </Tone>
                      </div>
                    ))}
                  </div>
                )
              )}

              {profileTab === 'skills' && (
                detailReq.data.skills.length === 0 ? (
                  <EmptyState
                    title="Chưa đủ dữ liệu năng lực"
                    text="Khi học viên hoàn thành câu hỏi luyện tập trong buổi học, biểu đồ năng lực sẽ hiển thị tại đây."
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {detailReq.data.skills.map((sk) => {
                      const pct = sk.accuracy_pct ?? 0;
                      return (
                        <div key={sk.skill} className="p-stu-skill-row">
                          <div className="p-stu-skill-row__head">
                            <strong>{sk.skill}</strong>
                            <span className="t-small t-muted tabular-nums">
                              {sk.correct}/{sk.total} câu đúng
                            </span>
                          </div>
                          <ProgressMeter value={pct} label={`${sk.skill}: ${pct}%`} />
                        </div>
                      );
                    })}
                  </div>
                )
              )}

              {profileTab === 'notes' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <Field
                    label="Ghi chú riêng của giáo viên"
                    hint="Chỉ bạn nhìn thấy ghi chú này — học viên không thấy."
                    wide
                  >
                    <textarea
                      className="t-input"
                      rows={6}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Ghi nhận điểm mạnh, điểm yếu, mục tiêu thi, lịch rảnh của học viên…"
                    />
                  </Field>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Btn
                      variant="primary"
                      loading={savingNote}
                      disabled={noteDraft === (activeStudent.private_notes || '')}
                      onClick={() => void savePrivateNotes()}
                    >
                      Lưu ghi chú
                    </Btn>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </SlideOverDrawer>
      )}

      {addOpen && (
        <AddStudentModal
          onClose={() => setAddOpen(false)}
          onSaved={() => {
            setAddOpen(false);
            req.reload();
          }}
        />
      )}
    </div>
  );
};

const AddStudentModal: React.FC<{ onClose: () => void; onSaved: () => void }> = ({ onClose, onSaved }) => {
  const toast = useToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const tags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await personalApi.createStudent({
        display_name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        tags,
        private_notes: notes.trim(),
      });
      toast({ tone: 'success', title: 'Đã thêm học viên mới' });
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được học viên', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Thêm học viên mới"
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" type="submit" form="ps-add-form" loading={busy}>
            Thêm học viên
          </Btn>
        </>
      }
    >
      <form id="ps-add-form" onSubmit={(e) => void submit(e)} className="t-form-grid">
        <Field label="Họ tên học viên" required wide>
          <input
            className="t-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="VD: Nguyễn Văn A"
            required
            autoFocus
          />
        </Field>
        <Field label="Email (tùy chọn)">
          <input
            className="t-input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="email@..."
          />
        </Field>
        <Field label="Số điện thoại (tùy chọn)">
          <input
            className="t-input tabular-nums"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="09xx..."
          />
        </Field>
        <Field label="Thẻ phân loại (tùy chọn)" hint="Phân cách bằng dấu phẩy, vd: TOEIC, Tối 3-5" wide>
          <input
            className="t-input"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="TOEIC, Mất gốc, 1-1"
          />
        </Field>
        <Field label="Ghi chú riêng" wide>
          <textarea
            className="t-input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Mục tiêu học tập, lưu ý riêng…"
          />
        </Field>
      </form>
    </Modal>
  );
};
