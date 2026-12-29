import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ActionMenu,
  Btn,
  Card,
  CodeChip,
  ConfirmDialog,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  Field,
  FilterChipBar,
  Loading,
  Modal,
  PageHeader,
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
import { IconPlay, IconPlus, IconTrash } from '../../teaching/components/Icons';
import { StudentGroupItem, personalApi } from '../api';

type DrawerTab = 'members' | 'sessions' | 'assignments';

const SESSION_STATUS_META: Record<
  string,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'muted' }
> = {
  LIVE: { label: 'Đang diễn ra', tone: 'danger' },
  SCHEDULED: { label: 'Đã lên lịch', tone: 'info' },
  UNSCHEDULED: { label: 'Chưa xếp lịch', tone: 'warning' },
  COMPLETED: { label: 'Đã kết thúc', tone: 'success' },
  CANCELLED: { label: 'Đã hủy', tone: 'muted' },
  DRAFT: { label: 'Nháp', tone: 'muted' },
};

function getInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const StudentGroupsPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const activeGroupId = sp.get('group_id') || null;

  const [q, setQ] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [createOpen, setCreateOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('members');

  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [pickStudentId, setPickStudentId] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{ id: string; name: string } | null>(null);

  const req = useAsync(() => personalApi.listGroups(), []);
  const studentsReq = useAsync(() => personalApi.listStudents({}), []);
  const detailReq = useAsync(
    () => (activeGroupId ? personalApi.getGroup(activeGroupId) : Promise.resolve(null)),
    [activeGroupId]
  );

  const allGroups = req.data?.items || [];
  const allStudents = studentsReq.data?.items || [];

  const openGroup = (id: string, tab: DrawerTab = 'members') => {
    const next = new URLSearchParams(sp);
    next.set('group_id', id);
    setSp(next, { replace: true });
    setDrawerTab(tab);
  };

  const closeGroup = () => {
    const next = new URLSearchParams(sp);
    next.delete('group_id');
    setSp(next, { replace: true });
  };

  const stats = useMemo(() => {
    let totalMembers = 0;
    let totalSessions = 0;
    for (const g of allGroups) {
      totalMembers += g.members_count || 0;
      totalSessions += g.sessions_count || 0;
    }
    const avgSize = allGroups.length > 0 ? Math.round((totalMembers / allGroups.length) * 10) / 10 : 0;
    return { totalGroups: allGroups.length, totalMembers, totalSessions, avgSize };
  }, [allGroups]);

  const filtered = useMemo(() => {
    const nq = normalizeViText(q);
    if (!nq) return allGroups;
    return allGroups.filter((g) => {
      const hay = normalizeViText(`${g.name} ${g.description || ''} ${(g.tags || []).join(' ')}`);
      return nq.split(/\s+/).every((tk) => hay.includes(tk));
    });
  }, [allGroups, q]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (q.trim()) chips.push({ key: 'q', label: 'Từ khóa', valueLabel: q.trim(), onRemove: () => setQ('') });
    return chips;
  }, [q]);

  const availableStudents = useMemo(() => {
    const existingRelIds = new Set(
      (detailReq.data?.members || []).map((m) => m.relationship_id).filter(Boolean)
    );
    return allStudents.filter((st) => !existingRelIds.has(st.id));
  }, [allStudents, detailReq.data?.members]);

  const studentOptions = useMemo(
    () => [
      { value: '', label: 'Chọn học viên có sẵn…' },
      ...availableStudents.map((st) => ({
        value: st.id,
        label: st.display_name,
        subtitle: st.email || st.phone || undefined,
      })),
    ],
    [availableStudents]
  );

  const startGroupSession = async (g: StudentGroupItem) => {
    try {
      const res = await personalApi.instantSession({
        title: `Buổi nhóm: ${g.name}`,
        audience_type: 'GROUP',
        student_group_id: g.id,
      });
      toast({
        tone: 'success',
        title: `Đã mở buổi nhóm: ${g.name}`,
        detail: res.session.join_code ? `Mã tham gia: ${res.session.join_code}` : undefined,
      });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi học', detail: errMsg(ex) });
    }
  };

  const addExistingStudent = async () => {
    if (!activeGroupId || !pickStudentId) return;
    setAddingMember(true);
    try {
      await personalApi.addGroupMember(activeGroupId, { relationship_id: pickStudentId });
      setPickStudentId('');
      toast({ tone: 'success', title: 'Đã thêm học viên vào nhóm' });
      detailReq.reload();
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được thành viên', detail: errMsg(ex) });
    } finally {
      setAddingMember(false);
    }
  };

  const addMemberByName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroupId || !memberName.trim()) return;
    setAddingMember(true);
    try {
      await personalApi.addGroupMember(activeGroupId, {
        display_name: memberName.trim(),
        email: memberEmail.trim() || undefined,
      });
      setMemberName('');
      setMemberEmail('');
      toast({ tone: 'success', title: 'Đã thêm thành viên vào nhóm' });
      detailReq.reload();
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được thành viên', detail: errMsg(ex) });
    } finally {
      setAddingMember(false);
    }
  };

  const confirmRemoveMember = async () => {
    if (!activeGroupId || !removeTarget) return;
    await personalApi.removeGroupMember(activeGroupId, removeTarget.id);
    toast({ tone: 'success', title: 'Đã gỡ thành viên khỏi nhóm', detail: removeTarget.name });
    setRemoveTarget(null);
    detailReq.reload();
    req.reload();
  };

  const activeDetail = detailReq.data;
  const activeGroup = activeDetail?.group;

  return (
    <div className="t-page">
      <PageHeader
        title="Nhóm học viên"
        subtitle="Nhóm linh hoạt không yêu cầu khóa học, khung chương trình hay lịch cố định."
        actions={
          <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setCreateOpen(true)}>
            Tạo nhóm
          </Btn>
        }
      />

      {/* KPI Strip phẳng 4 ô */}
      <div className="t-stats" style={{ marginBottom: 16 }}>
        <StatCard
          label="Tổng số nhóm"
          value={stats.totalGroups}
          hint="Nhóm đang quản lý"
          icon={<ContentTypeSymbol kind="cohort" size="sm" />}
        />
        <StatCard
          label="Tổng thành viên"
          value={stats.totalMembers}
          hint="Lượt tham gia trong các nhóm"
          icon={<ContentTypeSymbol kind="class" size="sm" />}
        />
        <StatCard
          label="Buổi học đã mở"
          value={stats.totalSessions}
          hint="Từ các nhóm học viên"
          icon={<ContentTypeSymbol kind="lesson" size="sm" />}
        />
        <StatCard
          label="Quy mô trung bình"
          value={stats.avgSize.toLocaleString('vi-VN')}
          hint="Thành viên / nhóm"
          icon={<ContentTypeSymbol kind="course" size="sm" />}
        />
      </div>

      {/* Thanh tìm kiếm & chuyển chế độ xem */}
      <div className="p-cls-toolbar">
        <div className="p-cls-toolbar__left">
          <div style={{ width: 280, maxWidth: '100%' }}>
            <SearchInput value={q} onChange={setQ} placeholder="Tìm tên nhóm, mô tả, thẻ…" label="Tìm nhóm học viên" />
          </div>
          <FilterChipBar chips={activeChips} onResetAll={() => setQ('')} inline />
        </div>
        <div className="p-cls-toolbar__right">
          <ViewModeToggle mode={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {req.loading && !req.data ? (
        <Loading rows={4} />
      ) : req.error ? (
        <ErrorState error={req.error} onRetry={req.reload} />
      ) : allGroups.length === 0 ? (
        <EmptyState
          title="Chưa có nhóm học viên nào"
          text="Tạo nhóm để mở buổi học nhanh và giao bài chung cho cả nhóm."
          action={
            <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setCreateOpen(true)}>
              Tạo nhóm đầu tiên
            </Btn>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không tìm thấy nhóm phù hợp"
          text="Thử thay đổi từ khóa tìm kiếm hoặc xóa bộ lọc."
          action={
            <Btn variant="secondary" onClick={() => setQ('')}>
              Xóa bộ lọc
            </Btn>
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="p-cls-grid">
          {filtered.map((g) => (
            <article key={g.id} className="p-cls-card edu-card-hover">
              <div className="p-cls-card__top">
                <div className="p-cls-card__identity">
                  <ContentTypeSymbol kind="cohort" size="sm" />
                  <Tone tone={g.status === 'ARCHIVED' ? 'muted' : 'success'}>
                    {g.status === 'ARCHIVED' ? 'Đã lưu trữ' : 'Hoạt động'}
                  </Tone>
                </div>
                <ActionMenu
                  label={`Thao tác cho nhóm ${g.name}`}
                  items={[
                    { id: 'members', label: 'Quản lý thành viên', onClick: () => openGroup(g.id, 'members') },
                    { id: 'sessions', label: 'Xem buổi học', onClick: () => openGroup(g.id, 'sessions') },
                    {
                      id: 'start',
                      label: 'Mở buổi dạy ngay',
                      icon: <IconPlay size={14} />,
                      onClick: () => void startGroupSession(g),
                    },
                  ]}
                />
              </div>

              <div>
                <button
                  type="button"
                  className="p-cls-card__title-btn"
                  onClick={() => openGroup(g.id, 'members')}
                >
                  {g.name}
                </button>
                <div
                  className="t-small t-muted"
                  style={{
                    marginTop: 4,
                    lineHeight: 1.45,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {g.description || 'Nhóm học viên tự do'}
                </div>
              </div>

              {g.tags && g.tags.length > 0 && (
                <div className="p-stu-tags">
                  {g.tags.map((tag) => (
                    <span key={tag} className="p-stu-tag">{tag}</span>
                  ))}
                </div>
              )}

              <div className="p-cls-card__stats tabular-nums">
                <span>
                  <strong>{g.members_count}</strong> thành viên
                </span>
                <span>
                  <strong>{g.sessions_count}</strong> buổi học
                </span>
              </div>

              <div className="p-cls-card__foot">
                <Btn small variant="secondary" onClick={() => openGroup(g.id, 'members')}>
                  Thành viên
                </Btn>
                <Btn
                  small
                  variant="primary"
                  icon={<IconPlay size={12} />}
                  onClick={() => void startGroupSession(g)}
                >
                  Dạy ngay
                </Btn>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <Card padded={false}>
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Nhóm học viên</th>
                  <th className="t-num-col" style={{ width: 112 }}>Thành viên</th>
                  <th className="t-num-col" style={{ width: 100 }}>Buổi học</th>
                  <th style={{ width: 128 }}>Trạng thái</th>
                  <th className="t-actions-col" style={{ width: 152 }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((g) => (
                  <tr key={g.id}>
                    <td>
                      <div className="p-stu-name-cell">
                        <ContentTypeSymbol kind="cohort" size="sm" />
                        <div style={{ minWidth: 0 }}>
                          <button
                            type="button"
                            className="p-cls-table-title"
                            onClick={() => openGroup(g.id, 'members')}
                          >
                            {g.name}
                          </button>
                          <div className="t-small t-muted">
                            {g.description || 'Nhóm học viên tự do'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="t-num-col tabular-nums">{g.members_count}</td>
                    <td className="t-num-col tabular-nums">{g.sessions_count}</td>
                    <td>
                      <Tone tone={g.status === 'ARCHIVED' ? 'muted' : 'success'}>
                        {g.status === 'ARCHIVED' ? 'Đã lưu trữ' : 'Hoạt động'}
                      </Tone>
                    </td>
                    <td className="t-actions-col">
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Btn
                          small
                          variant="secondary"
                          icon={<IconPlay size={12} />}
                          onClick={() => void startGroupSession(g)}
                        >
                          Dạy ngay
                        </Btn>
                        <ActionMenu
                          label={`Thao tác cho nhóm ${g.name}`}
                          items={[
                            { id: 'members', label: 'Quản lý thành viên', onClick: () => openGroup(g.id, 'members') },
                            { id: 'sessions', label: 'Xem buổi học', onClick: () => openGroup(g.id, 'sessions') },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* SlideOverDrawer chi tiết nhóm */}
      {activeGroupId && (
        <SlideOverDrawer
          title={activeGroup?.name || 'Chi tiết nhóm'}
          subtitle={activeGroup?.description || 'Nhóm học viên tự do'}
          width={560}
          onClose={closeGroup}
          footer={
            activeGroup ? (
              <>
                <Btn variant="secondary" onClick={closeGroup}>
                  Đóng
                </Btn>
                <Btn
                  variant="primary"
                  icon={<IconPlay size={14} />}
                  onClick={() => void startGroupSession(activeGroup)}
                >
                  Mở buổi dạy ngay
                </Btn>
              </>
            ) : undefined
          }
        >
          {detailReq.loading && !activeDetail ? (
            <Loading rows={4} />
          ) : detailReq.error ? (
            <ErrorState error={detailReq.error} onRetry={detailReq.reload} />
          ) : activeDetail && activeGroup ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <SegmentedControl<DrawerTab>
                size="sm"
                fullWidth
                ariaLabel="Mục quản lý nhóm"
                value={drawerTab}
                onChange={setDrawerTab}
                options={[
                  { value: 'members', label: 'Thành viên', count: activeDetail.members.length },
                  { value: 'sessions', label: 'Buổi học', count: activeDetail.sessions.length },
                  { value: 'assignments', label: 'Bài giao', count: activeDetail.assignments.length },
                ]}
              />

              {drawerTab === 'members' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {availableStudents.length > 0 && (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Field label="Thêm nhanh từ danh sách học viên" asDiv>
                          <SearchableSelect
                            ariaLabel="Chọn học viên có sẵn"
                            value={pickStudentId}
                            onChange={setPickStudentId}
                            options={studentOptions}
                            placeholder="Chọn học viên có sẵn…"
                          />
                        </Field>
                      </div>
                      <Btn
                        variant="secondary"
                        disabled={!pickStudentId}
                        loading={addingMember}
                        onClick={() => void addExistingStudent()}
                      >
                        Thêm
                      </Btn>
                    </div>
                  )}

                  <form onSubmit={(e) => void addMemberByName(e)} className="p-cls-drawer-add">
                    <Field label="Hoặc thêm thành viên mới" required>
                      <input
                        className="t-input"
                        value={memberName}
                        onChange={(e) => setMemberName(e.target.value)}
                        placeholder="Họ và tên"
                        required
                      />
                    </Field>
                    <Field label="Email (tùy chọn)">
                      <input
                        className="t-input"
                        type="email"
                        value={memberEmail}
                        onChange={(e) => setMemberEmail(e.target.value)}
                        placeholder="email@..."
                      />
                    </Field>
                    <Btn type="submit" variant="primary" loading={addingMember} icon={<IconPlus size={14} />}>
                      Thêm
                    </Btn>
                  </form>

                  {activeDetail.members.length === 0 ? (
                    <EmptyState
                      title="Chưa có thành viên"
                      text="Chọn học viên có sẵn hoặc thêm tên mới ở trên."
                    />
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {activeDetail.members.map((m) => (
                        <div key={m.id} className="p-cls-drawer-row">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                            <span className="p-stu-avatar" aria-hidden="true">
                              {getInitials(m.display_name)}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text-primary)' }}>
                                {m.display_name}
                              </div>
                              {m.email && <div className="t-small t-muted">{m.email}</div>}
                            </div>
                          </div>
                          <Btn
                            small
                            variant="ghost"
                            icon={<IconTrash size={13} />}
                            onClick={() => setRemoveTarget({ id: m.id, name: m.display_name })}
                          >
                            Gỡ
                          </Btn>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {drawerTab === 'sessions' && (
                activeDetail.sessions.length === 0 ? (
                  <EmptyState
                    title="Chưa có buổi học nào"
                    text="Nhấn Mở buổi dạy ngay để tạo buổi học gắn với nhóm này."
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {activeDetail.sessions.map((s) => {
                      const sm = SESSION_STATUS_META[s.lifecycle_status] || {
                        label: s.lifecycle_status,
                        tone: 'muted' as const,
                      };
                      return (
                        <div key={s.session_id} className="p-cls-drawer-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 13.5 }}>{s.session_title}</strong>
                              <Tone tone={sm.tone}>{sm.label}</Tone>
                              {s.join_code && <CodeChip>{s.join_code}</CodeChip>}
                            </div>
                            <div className="t-small t-muted tabular-nums" style={{ marginTop: 3 }}>
                              {s.scheduled_start_at
                                ? fmtDateTime(s.scheduled_start_at)
                                : s.actual_start_at
                                  ? fmtDateTime(s.actual_start_at)
                                  : 'Chưa xếp lịch'}
                              {s.duration_minutes ? ` · ${s.duration_minutes} phút` : ''}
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

              {drawerTab === 'assignments' && (
                activeDetail.assignments.length === 0 ? (
                  <EmptyState
                    title="Chưa có bài giao nào"
                    text="Chưa có bài tập nào được giao trực tiếp cho nhóm này."
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {activeDetail.assignments.map((a) => (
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
            </div>
          ) : null}
        </SlideOverDrawer>
      )}

      {createOpen && (
        <CreateGroupModal
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            req.reload();
          }}
        />
      )}

      {removeTarget && (
        <ConfirmDialog
          title="Gỡ thành viên khỏi nhóm?"
          message={`Học viên "${removeTarget.name}" sẽ được gỡ khỏi nhóm này (lịch sử buổi học trước đó vẫn được giữ nguyên).`}
          confirmLabel="Gỡ thành viên"
          danger
          onConfirm={confirmRemoveMember}
          onCancel={() => setRemoveTarget(null)}
        />
      )}
    </div>
  );
};

const CreateGroupModal: React.FC<{ onClose: () => void; onSaved: () => void }> = ({ onClose, onSaved }) => {
  const toast = useToast();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [tagsText, setTagsText] = useState('');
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
      await personalApi.createGroup({ name: name.trim(), description: desc.trim(), tags });
      toast({ tone: 'success', title: 'Đã tạo nhóm học viên' });
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được nhóm', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo nhóm học viên"
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" type="submit" form="sg-add-form" loading={busy}>
            Tạo nhóm
          </Btn>
        </>
      }
    >
      <form id="sg-add-form" onSubmit={(e) => void submit(e)} className="t-form-grid">
        <Field label="Tên nhóm" required wide>
          <input
            className="t-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="VD: TOEIC Target 650+"
            required
            autoFocus
          />
        </Field>
        <Field label="Mô tả (tùy chọn)" wide>
          <textarea
            className="t-input"
            rows={2}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Mục tiêu học tập, lịch dự kiến…"
          />
        </Field>
        <Field label="Thẻ phân loại (tùy chọn)" hint="Phân cách bằng dấu phẩy, vd: TOEIC, Cuối tuần" wide>
          <input
            className="t-input"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="TOEIC, Ngữ pháp, Nhóm nhỏ"
          />
        </Field>
      </form>
    </Modal>
  );
};
