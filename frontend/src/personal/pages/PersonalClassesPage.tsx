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
  NumberInput,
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
  safeHref,
  useAsync,
  useToast,
} from '../../teaching/ui';
import {
  IconArchiveBox,
  IconBookOpen,
  IconCalendar,
  IconEdit,
  IconExternalLink,
  IconPlay,
  IconPlus,
  IconTrash,
  IconVideo,
} from '../../teaching/components/Icons';
import { PersonalClassItem, PersonalCourseItem, personalApi } from '../api';

type DeliveryFilter = 'ALL' | 'ONLINE' | 'OFFLINE' | 'HYBRID';
type DeliveryMode = 'ONLINE' | 'OFFLINE' | 'HYBRID';
type DrawerTab = 'students' | 'sessions' | 'info';

const DELIVERY_META: Record<
  DeliveryMode,
  { label: string; tone: 'info' | 'success' | 'accent' }
> = {
  ONLINE: { label: 'Trực tuyến', tone: 'info' },
  OFFLINE: { label: 'Trực tiếp', tone: 'success' },
  HYBRID: { label: 'Kết hợp', tone: 'accent' },
};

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

export const PersonalClassesPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const initialCourseFilter = sp.get('course_id') || '';
  const activeClassId = sp.get('class_id') || null;

  const [q, setQ] = useState('');
  const [courseFilter, setCourseFilter] = useState(initialCourseFilter);
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilter>('ALL');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [editorTarget, setEditorTarget] = useState<PersonalClassItem | 'NEW' | null>(
    sp.get('create') === '1' ? 'NEW' : null
  );
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('students');
  const [stuName, setStuName] = useState('');
  const [stuEmail, setStuEmail] = useState('');
  const [addingStu, setAddingStu] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<PersonalClassItem | null>(null);
  const [removeStudentTarget, setRemoveStudentTarget] = useState<{ id: string; name: string } | null>(null);

  const coursesReq = useAsync(() => personalApi.listCourses(), []);
  const req = useAsync(() => personalApi.listClasses(), []);
  const detailReq = useAsync(
    () => (activeClassId ? personalApi.getClass(activeClassId) : Promise.resolve(null)),
    [activeClassId]
  );

  const allClasses = req.data?.items || [];
  const courses = coursesReq.data?.items || [];

  const setActiveClassId = (id: string | null) => {
    const next = new URLSearchParams(sp);
    if (id) {
      next.set('class_id', id);
      setDrawerTab('students');
    } else {
      next.delete('class_id');
    }
    setSp(next, { replace: true });
  };

  const stats = useMemo(() => {
    let totalStudents = 0;
    let totalSessions = 0;
    let linkedCourses = 0;
    for (const c of allClasses) {
      totalStudents += c.student_count || 0;
      totalSessions += c.sessions_count || 0;
      if (c.course_id) linkedCourses += 1;
    }
    return { totalClasses: allClasses.length, totalStudents, totalSessions, linkedCourses };
  }, [allClasses]);

  const filtered = useMemo(() => {
    const nq = normalizeViText(q);
    return allClasses.filter((cls) => {
      if (courseFilter && cls.course_id !== courseFilter) return false;
      if (deliveryFilter !== 'ALL' && cls.delivery_mode !== deliveryFilter) return false;
      if (!nq) return true;
      const hay = normalizeViText(
        `${cls.code} ${cls.title} ${cls.course_title || ''} ${cls.schedule_text || ''} ${cls.room || ''}`
      );
      return nq.split(/\s+/).every((tk) => hay.includes(tk));
    });
  }, [allClasses, courseFilter, deliveryFilter, q]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (q.trim()) {
      chips.push({ key: 'q', label: 'Từ khóa', valueLabel: q.trim(), onRemove: () => setQ('') });
    }
    if (courseFilter) {
      const courseName = courses.find((c) => c.id === courseFilter)?.title || courseFilter;
      chips.push({ key: 'course', label: 'Môn học', valueLabel: courseName, onRemove: () => setCourseFilter('') });
    }
    if (deliveryFilter !== 'ALL') {
      chips.push({
        key: 'delivery',
        label: 'Hình thức',
        valueLabel: DELIVERY_META[deliveryFilter].label,
        onRemove: () => setDeliveryFilter('ALL'),
      });
    }
    return chips;
  }, [q, courseFilter, courses, deliveryFilter]);

  const resetFilters = () => {
    setQ('');
    setCourseFilter('');
    setDeliveryFilter('ALL');
  };

  const courseOptions = useMemo(
    () => [
      { value: '', label: 'Tất cả môn học' },
      ...courses.map((c) => ({ value: c.id, label: c.title, subtitle: c.code })),
    ],
    [courses]
  );

  const launchClassSession = async (cls: PersonalClassItem) => {
    try {
      const res = await personalApi.launchClassSession(cls.id, { mode: 'LIVE' });
      toast({
        tone: 'success',
        title: 'Đã mở buổi học trực tiếp',
        detail: `Mã tham gia: ${res.session.join_code || ''}`,
      });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi học', detail: errMsg(ex) });
    }
  };

  const addStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassId || !stuName.trim()) return;
    setAddingStu(true);
    try {
      await personalApi.addClassStudent(activeClassId, {
        display_name: stuName.trim(),
        email: stuEmail.trim() || undefined,
      });
      setStuName('');
      setStuEmail('');
      toast({ tone: 'success', title: 'Đã thêm học viên vào lớp' });
      detailReq.reload();
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được học viên', detail: errMsg(ex) });
    } finally {
      setAddingStu(false);
    }
  };

  const confirmRemoveStudent = async () => {
    if (!activeClassId || !removeStudentTarget) return;
    await personalApi.removeClassStudent(activeClassId, removeStudentTarget.id);
    toast({ tone: 'success', title: 'Đã gỡ học viên khỏi lớp', detail: removeStudentTarget.name });
    setRemoveStudentTarget(null);
    detailReq.reload();
    req.reload();
  };

  const confirmDeleteClass = async () => {
    if (!deleteTarget) return;
    const res = await personalApi.deleteClass(deleteTarget.id);
    toast({
      tone: 'success',
      title: res.archived_id ? 'Đã lưu trữ lớp học' : 'Đã xóa lớp học',
      detail: res.message,
    });
    if (activeClassId === deleteTarget.id) setActiveClassId(null);
    setDeleteTarget(null);
    req.reload();
  };

  const activeDetail = detailReq.data;
  const activeClassItem = activeDetail?.class_item;
  const activeRoomHref = safeHref(activeClassItem?.room);

  return (
    <div className="t-page">
      <PageHeader
        title="Lớp học của tôi"
        subtitle="Quản lý lớp dạy kèm, lớp nhóm hoặc lớp gắn môn học — mở buổi giảng dạy trực tiếp chỉ với một lần bấm."
        actions={
          <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setEditorTarget('NEW')}>
            Tạo lớp học
          </Btn>
        }
      />

      {/* KPI Strip phẳng 4 ô */}
      <div className="t-stats" style={{ marginBottom: 16 }}>
        <StatCard
          label="Tổng số lớp"
          value={stats.totalClasses}
          hint="Lớp trong không gian cá nhân"
          icon={<ContentTypeSymbol kind="class" size="sm" />}
        />
        <StatCard
          label="Học viên theo học"
          value={stats.totalStudents}
          hint="Tổng sĩ số các lớp"
          icon={<ContentTypeSymbol kind="cohort" size="sm" />}
        />
        <StatCard
          label="Buổi học đã mở"
          value={stats.totalSessions}
          hint="Bao gồm đang diễn ra & lịch sử"
          icon={<ContentTypeSymbol kind="lesson" size="sm" />}
        />
        <StatCard
          label="Lớp gắn môn học"
          value={stats.linkedCourses}
          hint={`Trên ${courses.length} môn học cá nhân`}
          icon={<ContentTypeSymbol kind="course" size="sm" />}
        />
      </div>

      {/* Filter & View Mode Toolbar */}
      <div className="p-cls-toolbar">
        <div className="p-cls-toolbar__left">
          <div style={{ width: 256, maxWidth: '100%' }}>
            <SearchInput value={q} onChange={setQ} placeholder="Tìm mã, tên lớp, lịch học..." />
          </div>
          <div style={{ width: 220, maxWidth: '100%' }}>
            <SearchableSelect
              ariaLabel="Lọc theo môn học"
              value={courseFilter}
              onChange={setCourseFilter}
              options={courseOptions}
              placeholder="Tất cả môn học"
            />
          </div>
          <SegmentedControl<DeliveryFilter>
            size="sm"
            ariaLabel="Lọc theo hình thức dạy"
            value={deliveryFilter}
            onChange={setDeliveryFilter}
            options={[
              { value: 'ALL', label: 'Tất cả' },
              { value: 'ONLINE', label: 'Trực tuyến' },
              { value: 'OFFLINE', label: 'Trực tiếp' },
              { value: 'HYBRID', label: 'Kết hợp' },
            ]}
          />
        </div>
        <div className="p-cls-toolbar__right">
          <FilterChipBar chips={activeChips} onResetAll={resetFilters} inline />
          <ViewModeToggle mode={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {req.loading && !req.data ? (
        <Loading rows={4} />
      ) : req.error ? (
        <ErrorState error={req.error} onRetry={req.reload} />
      ) : allClasses.length === 0 ? (
        <EmptyState
          title="Chưa có lớp học nào"
          text="Tạo lớp mới để quản lý học viên, gắn môn học (tùy chọn) và mở buổi giảng dạy trực tiếp."
          action={
            <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setEditorTarget('NEW')}>
              Tạo lớp đầu tiên
            </Btn>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không tìm thấy lớp học phù hợp"
          text="Thử thay đổi từ khóa hoặc xóa bộ lọc đang áp dụng để xem lại danh sách lớp."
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
                  <th>Lớp học</th>
                  <th style={{ width: 120 }}>Hình thức</th>
                  <th style={{ width: 220 }}>Lịch / Phòng</th>
                  <th className="t-num-col" style={{ width: 100 }}>Học viên</th>
                  <th className="t-num-col" style={{ width: 88 }}>Buổi học</th>
                  <th className="t-actions-col" style={{ width: 150 }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((cls) => {
                  const delMeta = DELIVERY_META[cls.delivery_mode] || DELIVERY_META.ONLINE;
                  const roomHref = safeHref(cls.room);
                  return (
                    <tr key={cls.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <ContentTypeSymbol kind="class" size="sm" />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="p-cls-table-title"
                                onClick={() => setActiveClassId(cls.id)}
                              >
                                {cls.title}
                              </button>
                              <CodeChip>{cls.code}</CodeChip>
                            </div>
                            <div className="t-sub t-small">
                              {cls.course_title ? `Môn: ${cls.course_title}` : 'Không gắn môn'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <Tone tone={delMeta.tone}>{delMeta.label}</Tone>
                      </td>
                      <td>
                        <div className="t-small">{cls.schedule_text || 'Lịch linh hoạt'}</div>
                        {cls.room && (
                          <div className="t-sub t-small">
                            {roomHref ? (
                              <a href={roomHref} target="_blank" rel="noreferrer" className="p-cls-card__link">
                                Mở link phòng <IconExternalLink size={11} />
                              </a>
                            ) : (
                              cls.room
                            )}
                          </div>
                        )}
                      </td>
                      <td className="t-num-col tabular-nums">
                        {cls.student_count}
                        {cls.max_students ? `/${cls.max_students}` : ''}
                      </td>
                      <td className="t-num-col tabular-nums">{cls.sessions_count}</td>
                      <td className="t-actions-col">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Btn
                            small
                            variant="primary"
                            icon={<IconPlay size={12} />}
                            onClick={() => void launchClassSession(cls)}
                          >
                            Dạy ngay
                          </Btn>
                          <ActionMenu
                            label={`Thao tác cho lớp ${cls.title}`}
                            items={[
                              {
                                id: 'detail',
                                label: 'Xem chi tiết',
                                onClick: () => setActiveClassId(cls.id),
                              },
                              {
                                id: 'edit',
                                label: 'Chỉnh sửa lớp',
                                icon: <IconEdit size={14} />,
                                onClick: () => setEditorTarget(cls),
                              },
                              {
                                id: 'delete',
                                label: cls.sessions_count > 0 ? 'Lưu trữ lớp' : 'Xóa lớp',
                                icon: cls.sessions_count > 0 ? <IconArchiveBox size={14} /> : <IconTrash size={14} />,
                                tone: 'danger',
                                onClick: () => setDeleteTarget(cls),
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
          {filtered.map((cls) => {
            const delMeta = DELIVERY_META[cls.delivery_mode] || DELIVERY_META.ONLINE;
            const roomHref = safeHref(cls.room);
            return (
              <article key={cls.id} className="p-cls-card edu-card-hover">
                <div className="p-cls-card__top">
                  <div className="p-cls-card__identity">
                    <ContentTypeSymbol kind="class" size="sm" />
                    <CodeChip>{cls.code}</CodeChip>
                    <Tone tone={delMeta.tone}>{delMeta.label}</Tone>
                  </div>
                  <ActionMenu
                    label={`Thao tác cho lớp ${cls.title}`}
                    items={[
                      {
                        id: 'detail',
                        label: 'Xem chi tiết',
                        onClick: () => setActiveClassId(cls.id),
                      },
                      {
                        id: 'edit',
                        label: 'Chỉnh sửa lớp',
                        icon: <IconEdit size={14} />,
                        onClick: () => setEditorTarget(cls),
                      },
                      {
                        id: 'delete',
                        label: cls.sessions_count > 0 ? 'Lưu trữ lớp' : 'Xóa lớp',
                        icon: cls.sessions_count > 0 ? <IconArchiveBox size={14} /> : <IconTrash size={14} />,
                        tone: 'danger',
                        onClick: () => setDeleteTarget(cls),
                      },
                    ]}
                  />
                </div>

                <div>
                  <button
                    type="button"
                    className="p-cls-card__title-btn"
                    onClick={() => setActiveClassId(cls.id)}
                  >
                    {cls.title}
                  </button>
                  {cls.course_title && (
                    <div className="p-cls-card__course" style={{ marginTop: 4 }}>
                      <IconBookOpen size={13} />
                      <span className="p-cls-card__meta-text">{cls.course_title}</span>
                    </div>
                  )}
                </div>

                <div className="p-cls-card__meta-list">
                  <div className="p-cls-card__meta-row">
                    <IconCalendar size={13} />
                    <span className="p-cls-card__meta-text">{cls.schedule_text || 'Lịch học linh hoạt'}</span>
                  </div>
                  <div className="p-cls-card__meta-row">
                    <IconVideo size={13} />
                    {roomHref ? (
                      <a href={roomHref} target="_blank" rel="noreferrer" className="p-cls-card__link">
                        Mở link phòng học <IconExternalLink size={11} />
                      </a>
                    ) : (
                      <span className="p-cls-card__meta-text">{cls.room || 'Chưa gắn phòng / link'}</span>
                    )}
                  </div>
                </div>

                {cls.max_students ? (
                  <div>
                    <div className="p-cls-card__stats tabular-nums" style={{ marginBottom: 4 }}>
                      <span>Sĩ số lớp</span>
                      <span>{cls.sessions_count} buổi học</span>
                    </div>
                    <ProgressMeter
                      value={cls.student_count}
                      total={cls.max_students}
                      label={`Sĩ số ${cls.student_count}/${cls.max_students} học viên`}
                    />
                  </div>
                ) : (
                  <div className="p-cls-card__stats tabular-nums">
                    <span>{cls.student_count} học viên</span>
                    <span>{cls.sessions_count} buổi học</span>
                  </div>
                )}

                <div className="p-cls-card__foot">
                  <Btn small variant="secondary" onClick={() => setActiveClassId(cls.id)}>
                    Chi tiết
                  </Btn>
                  <Btn
                    small
                    variant="primary"
                    icon={<IconPlay size={12} />}
                    onClick={() => void launchClassSession(cls)}
                  >
                    Dạy ngay
                  </Btn>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* SlideOverDrawer chi tiết lớp học */}
      {activeClassId && (
        <SlideOverDrawer
          title={activeClassItem ? activeClassItem.title : 'Chi tiết lớp học'}
          subtitle={
            activeClassItem ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <CodeChip>{activeClassItem.code}</CodeChip>
                <span>
                  {activeClassItem.course_title ? `Môn: ${activeClassItem.course_title}` : 'Không gắn môn'}
                </span>
              </span>
            ) : undefined
          }
          width={560}
          onClose={() => setActiveClassId(null)}
          footer={
            activeClassItem ? (
              <>
                <Btn
                  variant="secondary"
                  icon={<IconEdit size={14} />}
                  onClick={() => setEditorTarget(activeClassItem)}
                >
                  Sửa lớp
                </Btn>
                <Btn
                  variant="primary"
                  icon={<IconPlay size={14} />}
                  onClick={() => void launchClassSession(activeClassItem)}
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
          ) : activeDetail && activeClassItem ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <SegmentedControl<DrawerTab>
                size="sm"
                fullWidth
                ariaLabel="Mục quản lý lớp học"
                value={drawerTab}
                onChange={setDrawerTab}
                options={[
                  { value: 'students', label: 'Học viên', count: activeDetail.members.length },
                  { value: 'sessions', label: 'Buổi học', count: activeDetail.sessions.length },
                  { value: 'info', label: 'Thông tin' },
                ]}
              />

              {drawerTab === 'students' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <form onSubmit={(e) => void addStudent(e)} className="p-cls-drawer-add">
                    <Field label="Họ và tên" required>
                      <input
                        className="t-input"
                        value={stuName}
                        onChange={(e) => setStuName(e.target.value)}
                        placeholder="Nguyễn Văn A"
                        required
                      />
                    </Field>
                    <Field label="Email (tùy chọn)">
                      <input
                        className="t-input"
                        type="email"
                        value={stuEmail}
                        onChange={(e) => setStuEmail(e.target.value)}
                        placeholder="email@..."
                      />
                    </Field>
                    <Btn type="submit" variant="primary" loading={addingStu} icon={<IconPlus size={14} />}>
                      Thêm
                    </Btn>
                  </form>

                  {activeDetail.members.length === 0 ? (
                    <EmptyState
                      title="Chưa có học viên"
                      text="Thêm học viên ở biểu mẫu trên hoặc gửi mã QR khi mở buổi học trực tiếp."
                    />
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {activeDetail.members.map((m) => (
                        <div key={m.id} className="p-cls-drawer-row">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                            <span className="p-cls-drawer-avatar" aria-hidden="true">
                              {getInitials(m.display_name)}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text-primary)' }}>
                                {m.display_name}
                              </div>
                              {m.email && <div className="t-sub t-small">{m.email}</div>}
                            </div>
                          </div>
                          <Btn
                            small
                            variant="ghost"
                            icon={<IconTrash size={13} />}
                            onClick={() => setRemoveStudentTarget({ id: m.id, name: m.display_name })}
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
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {activeDetail.sessions.length === 0 ? (
                    <EmptyState
                      title="Chưa có buổi học nào"
                      text="Nhấn Mở buổi dạy ngay để tạo buổi học trực tiếp gắn với lớp này."
                      action={
                        <Btn
                          variant="primary"
                          icon={<IconPlay size={14} />}
                          onClick={() => void launchClassSession(activeClassItem)}
                        >
                          Mở buổi dạy ngay
                        </Btn>
                      }
                    />
                  ) : (
                    activeDetail.sessions.map((s) => {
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
                            <div className="t-sub t-small tabular-nums" style={{ marginTop: 3 }}>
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
                    })
                  )}
                </div>
              )}

              {drawerTab === 'info' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <dl className="p-cls-info-grid">
                    <div className="p-cls-info-item">
                      <dt>Mã lớp</dt>
                      <dd>
                        <CodeChip>{activeClassItem.code}</CodeChip>
                      </dd>
                    </div>
                    <div className="p-cls-info-item">
                      <dt>Hình thức dạy</dt>
                      <dd>
                        <Tone tone={(DELIVERY_META[activeClassItem.delivery_mode] || DELIVERY_META.ONLINE).tone}>
                          {(DELIVERY_META[activeClassItem.delivery_mode] || DELIVERY_META.ONLINE).label}
                        </Tone>
                      </dd>
                    </div>
                    <div className="p-cls-info-item">
                      <dt>Sĩ số</dt>
                      <dd className="tabular-nums">
                        {activeClassItem.student_count}
                        {activeClassItem.max_students ? ` / ${activeClassItem.max_students}` : ' học viên'}
                      </dd>
                    </div>
                    <div className="p-cls-info-item">
                      <dt>Số buổi học</dt>
                      <dd className="tabular-nums">{activeClassItem.sessions_count} buổi</dd>
                    </div>
                    <div className="p-cls-info-item p-cls-info-item--wide">
                      <dt>Môn học liên kết</dt>
                      <dd>{activeClassItem.course_title || 'Không gắn môn'}</dd>
                    </div>
                    <div className="p-cls-info-item p-cls-info-item--wide">
                      <dt>Lịch học dự kiến</dt>
                      <dd>{activeClassItem.schedule_text || 'Linh hoạt'}</dd>
                    </div>
                    <div className="p-cls-info-item p-cls-info-item--wide">
                      <dt>Phòng học / Link</dt>
                      <dd>
                        {activeRoomHref ? (
                          <a href={activeRoomHref} target="_blank" rel="noreferrer" className="p-cls-card__link">
                            {activeClassItem.room} <IconExternalLink size={12} />
                          </a>
                        ) : (
                          activeClassItem.room || 'Chưa cập nhật'
                        )}
                      </dd>
                    </div>
                    {activeClassItem.description && (
                      <div className="p-cls-info-item p-cls-info-item--wide">
                        <dt>Ghi chú</dt>
                        <dd style={{ fontWeight: 400 }}>{activeClassItem.description}</dd>
                      </div>
                    )}
                  </dl>

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Btn
                      variant="danger"
                      small
                      icon={activeClassItem.sessions_count > 0 ? <IconArchiveBox size={14} /> : <IconTrash size={14} />}
                      onClick={() => setDeleteTarget(activeClassItem)}
                    >
                      {activeClassItem.sessions_count > 0 ? 'Lưu trữ lớp học' : 'Xóa lớp học'}
                    </Btn>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </SlideOverDrawer>
      )}

      {/* Modal tạo / chỉnh sửa lớp */}
      {editorTarget && (
        <ClassModal
          initial={editorTarget === 'NEW' ? null : editorTarget}
          defaultCourseId={initialCourseFilter}
          courses={courses}
          onClose={() => setEditorTarget(null)}
          onSaved={() => {
            setEditorTarget(null);
            req.reload();
            if (activeClassId) detailReq.reload();
          }}
        />
      )}

      {/* Confirm xóa / lưu trữ lớp */}
      {deleteTarget && (
        <ConfirmDialog
          title={deleteTarget.sessions_count > 0 ? 'Lưu trữ lớp học?' : 'Xóa lớp học?'}
          message={
            deleteTarget.sessions_count > 0
              ? `Lớp "${deleteTarget.title}" đã có ${deleteTarget.sessions_count} buổi học nên sẽ được chuyển sang trạng thái lưu trữ để giữ lịch sử giảng dạy.`
              : `Bạn có chắc muốn xóa vĩnh viễn lớp "${deleteTarget.title}"? Hành động này không thể hoàn tác.`
          }
          confirmLabel={deleteTarget.sessions_count > 0 ? 'Lưu trữ' : 'Xóa lớp'}
          danger
          onConfirm={confirmDeleteClass}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {/* Confirm gỡ học viên */}
      {removeStudentTarget && (
        <ConfirmDialog
          title="Gỡ học viên khỏi lớp?"
          message={`Học viên "${removeStudentTarget.name}" sẽ được gỡ khỏi danh sách lớp này (dữ liệu buổi học cũ vẫn được giữ nguyên).`}
          confirmLabel="Gỡ học viên"
          danger
          onConfirm={confirmRemoveStudent}
          onCancel={() => setRemoveStudentTarget(null)}
        />
      )}
    </div>
  );
};

const ClassModal: React.FC<{
  initial: PersonalClassItem | null;
  defaultCourseId: string;
  courses: PersonalCourseItem[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ initial, defaultCourseId, courses, onClose, onSaved }) => {
  const toast = useToast();
  const [title, setTitle] = useState(initial?.title || '');
  const [code, setCode] = useState(initial?.code || '');
  const [courseId, setCourseId] = useState(initial?.course_id || defaultCourseId || '');
  const [scheduleText, setScheduleText] = useState(initial?.schedule_text || '');
  const [room, setRoom] = useState(initial?.room || '');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(initial?.delivery_mode || 'ONLINE');
  const [maxStudents, setMaxStudents] = useState(initial?.max_students ? String(initial.max_students) : '');
  const [description, setDescription] = useState(initial?.description || '');
  const [saving, setSaving] = useState(false);

  const courseOptions = useMemo(
    () => [
      { value: '', label: 'Không gắn môn' },
      ...courses.map((c) => ({ value: c.id, label: c.title, subtitle: c.code })),
    ],
    [courses]
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast({ tone: 'error', title: 'Vui lòng nhập tên lớp học' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        code: code.trim() || undefined,
        course_id: courseId || null,
        schedule_text: scheduleText.trim(),
        room: room.trim(),
        delivery_mode: deliveryMode,
        max_students: maxStudents.trim() ? Number(maxStudents) : null,
        description: description.trim(),
      };
      if (initial) {
        await personalApi.updateClass(initial.id, payload);
        toast({ tone: 'success', title: 'Đã cập nhật lớp học' });
      } else {
        await personalApi.createClass(payload);
        toast({ tone: 'success', title: 'Đã tạo lớp học mới' });
      }
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được lớp học', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={initial ? 'Chỉnh sửa lớp học' : 'Tạo lớp học mới'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>
            Hủy
          </Btn>
          <Btn variant="primary" loading={saving} onClick={(e) => void submit(e)}>
            {initial ? 'Lưu thay đổi' : 'Tạo lớp học'}
          </Btn>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Tên lớp học" required>
          <input
            className="t-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="vd: Lớp TOEIC 650+ Tối T2-T4"
            autoFocus
            required
          />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="Mã lớp (tùy chọn)">
            <input
              className="t-input"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Tự sinh nếu để trống"
            />
          </Field>
          <Field label="Gắn môn học (tùy chọn)" asDiv>
            <SearchableSelect
              ariaLabel="Chọn môn học gắn với lớp"
              value={courseId}
              onChange={setCourseId}
              options={courseOptions}
              placeholder="Không gắn môn"
            />
          </Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 150px', gap: 10, alignItems: 'start' }}>
          <Field label="Hình thức dạy" asDiv>
            <SegmentedControl<DeliveryMode>
              size="sm"
              fullWidth
              ariaLabel="Hình thức dạy"
              value={deliveryMode}
              onChange={setDeliveryMode}
              options={[
                { value: 'ONLINE', label: 'Trực tuyến' },
                { value: 'OFFLINE', label: 'Trực tiếp' },
                { value: 'HYBRID', label: 'Kết hợp' },
              ]}
            />
          </Field>
          <Field label="Sĩ số tối đa">
            <NumberInput
              className="t-input"
              allowDecimal={false}
              value={maxStudents}
              onChange={(e) => setMaxStudents(e.target.value)}
              min={1}
              placeholder="Không giới hạn"
            />
          </Field>
        </div>
        <Field label="Lịch học dự kiến (tùy chọn)">
          <input
            className="t-input"
            value={scheduleText}
            onChange={(e) => setScheduleText(e.target.value)}
            placeholder="vd: Thứ 2, Thứ 4 · 19:00 - 20:30"
          />
        </Field>
        <Field label="Phòng học / Link Meet, Zoom (tùy chọn)">
          <input
            className="t-input"
            value={room}
            onChange={(e) => setRoom(e.target.value)}
            placeholder="vd: https://meet.google.com/... hoặc địa chỉ dạy kèm"
          />
        </Field>
        <Field label="Ghi chú thêm">
          <textarea
            className="t-input"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Mô tả hoặc ghi chú cho lớp học..."
          />
        </Field>
      </form>
    </Modal>
  );
};
