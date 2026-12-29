import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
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
  SearchInput,
  SegmentedControl,
  SlideOverDrawer,
  StatCard,
  Tone,
  ViewModeToggle,
  errMsg,
  normalizeViText,
  useAsync,
  useToast,
} from '../../teaching/ui';
import {
  IconArchiveBox,
  IconEdit,
  IconPlus,
  IconRestore,
  IconTrash,
} from '../../teaching/components/Icons';
import { PersonalCourseItem, personalApi } from '../api';

type CourseStatusFilter = 'ACTIVE' | 'ARCHIVED' | 'ALL';
type DrawerTab = 'info' | 'classes';

export const PersonalCoursesPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const activeCourseId = sp.get('course_id') || null;

  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<CourseStatusFilter>('ACTIVE');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [editorTarget, setEditorTarget] = useState<PersonalCourseItem | 'NEW' | null>(
    sp.get('create') === '1' ? 'NEW' : null
  );
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('info');
  const [deleteTarget, setDeleteTarget] = useState<PersonalCourseItem | null>(null);

  const req = useAsync(() => personalApi.listCourses({ archived: 1 }), []);
  const classesReq = useAsync(() => personalApi.listClasses(), []);

  const allCourses = req.data?.items || [];
  const allClasses = classesReq.data?.items || [];

  const setActiveCourseId = (id: string | null, tab: DrawerTab = 'info') => {
    const next = new URLSearchParams(sp);
    if (id) {
      next.set('course_id', id);
      setDrawerTab(tab);
    } else {
      next.delete('course_id');
    }
    setSp(next, { replace: true });
  };

  const closeEditor = () => {
    setEditorTarget(null);
    if (sp.has('create')) {
      const next = new URLSearchParams(sp);
      next.delete('create');
      setSp(next, { replace: true });
    }
  };

  const stats = useMemo(() => {
    let activeCount = 0;
    let archivedCount = 0;
    let activeClasses = 0;
    let activeLessons = 0;
    let activePeriods = 0;
    for (const c of allCourses) {
      if (c.status === 'ARCHIVED') {
        archivedCount += 1;
      } else {
        activeCount += 1;
        activeClasses += c.classes_count || 0;
        activeLessons += c.lessons_count || 0;
        activePeriods += (c.theory_periods || 0) + (c.practice_periods || 0);
      }
    }
    return {
      activeCount,
      archivedCount,
      allCount: allCourses.length,
      activeClasses,
      activeLessons,
      activePeriods,
    };
  }, [allCourses]);

  const filtered = useMemo(() => {
    const nq = normalizeViText(q);
    return allCourses.filter((c) => {
      if (statusFilter === 'ACTIVE' && c.status === 'ARCHIVED') return false;
      if (statusFilter === 'ARCHIVED' && c.status !== 'ARCHIVED') return false;
      if (!nq) return true;
      const hay = normalizeViText(`${c.code} ${c.title} ${c.subject || ''} ${c.description || ''}`);
      return nq.split(/\s+/).every((tk) => hay.includes(tk));
    });
  }, [allCourses, statusFilter, q]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (q.trim()) {
      chips.push({ key: 'q', label: 'Từ khóa', valueLabel: q.trim(), onRemove: () => setQ('') });
    }
    if (statusFilter !== 'ACTIVE') {
      chips.push({
        key: 'status',
        label: 'Trạng thái',
        valueLabel: statusFilter === 'ARCHIVED' ? 'Đã lưu trữ' : 'Tất cả',
        onRemove: () => setStatusFilter('ACTIVE'),
      });
    }
    return chips;
  }, [q, statusFilter]);

  const resetFilters = () => {
    setQ('');
    setStatusFilter('ACTIVE');
  };

  const handleRestore = async (c: PersonalCourseItem) => {
    try {
      await personalApi.updateCourse(c.id, { archived: false });
      toast({ tone: 'success', title: 'Đã khôi phục môn học', detail: c.title });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không khôi phục được môn học', detail: errMsg(ex) });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const res = await personalApi.deleteCourse(deleteTarget.id);
    toast({
      tone: 'success',
      title: res.archived_id ? 'Đã chuyển môn học sang lưu trữ' : 'Đã xóa môn học',
      detail: res.message,
    });
    if (activeCourseId === deleteTarget.id && !res.archived_id) {
      setActiveCourseId(null);
    }
    setDeleteTarget(null);
    req.reload();
  };

  const activeCourse = useMemo(
    () => (activeCourseId ? allCourses.find((c) => c.id === activeCourseId) || null : null),
    [allCourses, activeCourseId]
  );

  const activeCourseClasses = useMemo(
    () => (activeCourse ? allClasses.filter((cls) => cls.course_id === activeCourse.id) : []),
    [allClasses, activeCourse]
  );

  return (
    <div className="t-page">
      <PageHeader
        title="Môn học của tôi"
        subtitle="Tự tạo và quản lý môn học riêng theo nhu cầu giảng dạy cá nhân — không cần khoa, bộ môn hay trung tâm."
        actions={
          <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setEditorTarget('NEW')}>
            Tạo môn học
          </Btn>
        }
      />

      {/* KPI Strip phẳng 4 ô */}
      <div className="t-stats" style={{ marginBottom: 16 }}>
        <StatCard
          label="Môn đang dạy"
          value={stats.activeCount}
          hint={stats.archivedCount > 0 ? `${stats.archivedCount} môn đã lưu trữ` : 'Môn trong không gian cá nhân'}
          icon={<ContentTypeSymbol kind="course" size="sm" />}
        />
        <StatCard
          label="Lớp học gắn môn"
          value={stats.activeClasses}
          hint="Trên các môn đang dùng"
          icon={<ContentTypeSymbol kind="class" size="sm" />}
        />
        <StatCard
          label="Bài giảng liên kết"
          value={stats.activeLessons}
          hint="Khớp theo lĩnh vực / tên môn"
          icon={<ContentTypeSymbol kind="lesson" size="sm" />}
        />
        <StatCard
          label="Tổng thời lượng"
          value={`${stats.activePeriods} tiết`}
          hint="Lý thuyết & thực hành"
          icon={<ContentTypeSymbol kind="curriculum" size="sm" />}
        />
      </div>

      {/* Thanh lọc & chuyển chế độ xem */}
      <div className="p-cls-toolbar">
        <div className="p-cls-toolbar__left">
          <SegmentedControl<CourseStatusFilter>
            size="sm"
            ariaLabel="Lọc trạng thái môn học"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'ACTIVE', label: 'Đang dùng', count: stats.activeCount },
              { value: 'ARCHIVED', label: 'Đã lưu trữ', count: stats.archivedCount },
              { value: 'ALL', label: 'Tất cả', count: stats.allCount },
            ]}
          />
          <div style={{ width: 264, maxWidth: '100%' }}>
            <SearchInput value={q} onChange={setQ} placeholder="Tìm mã hoặc tên môn học…" label="Tìm môn học" />
          </div>
          <FilterChipBar chips={activeChips} onResetAll={resetFilters} inline />
        </div>
        <div className="p-cls-toolbar__right">
          <ViewModeToggle mode={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {req.loading && !req.data ? (
        <Loading rows={4} />
      ) : req.error ? (
        <ErrorState error={req.error} onRetry={req.reload} />
      ) : allCourses.length === 0 ? (
        <EmptyState
          title="Chưa có môn học nào"
          text="Hãy tạo môn học đầu tiên để gom bài giảng và mở các lớp học tương ứng."
          action={
            <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setEditorTarget('NEW')}>
              Tạo môn học đầu tiên
            </Btn>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không tìm thấy môn học phù hợp"
          text="Thử thay đổi từ khóa hoặc xóa bộ lọc trạng thái để xem lại danh sách môn."
          action={
            <Btn variant="secondary" onClick={resetFilters}>
              Xóa bộ lọc
            </Btn>
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="p-cls-grid">
          {filtered.map((c) => {
            const isArchived = c.status === 'ARCHIVED';
            const totalPeriods = (c.theory_periods || 0) + (c.practice_periods || 0);
            return (
              <article key={c.id} className="p-cls-card edu-card-hover">
                <div className="p-cls-card__top">
                  <div className="p-cls-card__identity">
                    <ContentTypeSymbol kind="course" size="sm" />
                    <CodeChip>{c.code}</CodeChip>
                    <Tone tone={isArchived ? 'muted' : 'info'}>
                      {isArchived ? 'Đã lưu trữ' : c.subject || 'Môn cá nhân'}
                    </Tone>
                  </div>
                  <ActionMenu
                    label={`Thao tác cho môn ${c.title}`}
                    items={[
                      {
                        id: 'detail',
                        label: 'Xem chi tiết',
                        onClick: () => setActiveCourseId(c.id, 'info'),
                      },
                      {
                        id: 'edit',
                        label: 'Chỉnh sửa môn',
                        icon: <IconEdit size={14} />,
                        onClick: () => setEditorTarget(c),
                      },
                      ...(isArchived
                        ? [
                            {
                              id: 'restore',
                              label: 'Khôi phục môn học',
                              icon: <IconRestore size={14} />,
                              onClick: () => void handleRestore(c),
                            },
                          ]
                        : [
                            {
                              id: 'delete',
                              label: c.classes_count > 0 ? 'Lưu trữ môn' : 'Xóa môn',
                              icon: c.classes_count > 0 ? <IconArchiveBox size={14} /> : <IconTrash size={14} />,
                              tone: 'danger' as const,
                              onClick: () => setDeleteTarget(c),
                            },
                          ]),
                    ]}
                  />
                </div>

                <div>
                  <button
                    type="button"
                    className="p-cls-card__title-btn"
                    onClick={() => setActiveCourseId(c.id, 'info')}
                  >
                    {c.title}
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
                    {c.description || 'Chưa có mô tả cho môn học này.'}
                  </div>
                </div>

                <div className="p-cls-card__stats tabular-nums">
                  <span>
                    {c.classes_count} lớp học · {c.lessons_count} bài giảng · {totalPeriods} tiết
                  </span>
                </div>

                <div className="p-cls-card__foot">
                  <Link
                    className="t-btn t-btn--secondary t-btn--small"
                    to={`/personal/lessons?subject=${encodeURIComponent(c.subject || c.title)}`}
                  >
                    Bài giảng ({c.lessons_count})
                  </Link>
                  <Btn
                    small
                    variant="primary"
                    icon={<IconPlus size={13} />}
                    onClick={() => nav(`/personal/classes?course_id=${encodeURIComponent(c.id)}&create=1`)}
                  >
                    Mở lớp
                  </Btn>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <Card padded={false}>
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Môn học</th>
                  <th style={{ width: 160 }}>Lĩnh vực</th>
                  <th className="t-num-col" style={{ width: 88 }}>Lớp học</th>
                  <th className="t-num-col" style={{ width: 92 }}>Bài giảng</th>
                  <th className="t-num-col" style={{ width: 108 }}>Số tiết</th>
                  <th style={{ width: 124 }}>Trạng thái</th>
                  <th className="t-actions-col" style={{ width: 152 }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => {
                  const isArchived = c.status === 'ARCHIVED';
                  const totalPeriods = (c.theory_periods || 0) + (c.practice_periods || 0);
                  return (
                    <tr key={c.id}>
                      <td>
                        <div className="p-stu-name-cell">
                          <ContentTypeSymbol kind="course" size="sm" />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="p-cls-table-title"
                                onClick={() => setActiveCourseId(c.id, 'info')}
                              >
                                {c.title}
                              </button>
                              <CodeChip>{c.code}</CodeChip>
                            </div>
                            <div className="p-ses-cell-sub">
                              {c.description || 'Chưa có mô tả cho môn học này.'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>{c.subject || <span className="t-muted">—</span>}</td>
                      <td className="t-num-col tabular-nums">{c.classes_count}</td>
                      <td className="t-num-col tabular-nums">{c.lessons_count}</td>
                      <td className="t-num-col tabular-nums">
                        <div>{totalPeriods}</div>
                        {totalPeriods > 0 && (
                          <div className="p-ses-cell-sub">
                            {c.theory_periods} LT / {c.practice_periods} TH
                          </div>
                        )}
                      </td>
                      <td>
                        <Tone tone={isArchived ? 'muted' : 'success'}>
                          {isArchived ? 'Đã lưu trữ' : 'Đang dùng'}
                        </Tone>
                      </td>
                      <td className="t-actions-col">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Btn
                            small
                            variant="secondary"
                            onClick={() => nav(`/personal/classes?course_id=${encodeURIComponent(c.id)}&create=1`)}
                          >
                            + Mở lớp
                          </Btn>
                          <ActionMenu
                            label={`Thao tác cho môn ${c.title}`}
                            items={[
                              {
                                id: 'detail',
                                label: 'Xem chi tiết',
                                onClick: () => setActiveCourseId(c.id, 'info'),
                              },
                              {
                                id: 'lessons',
                                label: `Xem bài giảng (${c.lessons_count})`,
                                onClick: () => nav(`/personal/lessons?subject=${encodeURIComponent(c.subject || c.title)}`),
                              },
                              {
                                id: 'edit',
                                label: 'Chỉnh sửa môn',
                                icon: <IconEdit size={14} />,
                                onClick: () => setEditorTarget(c),
                              },
                              ...(isArchived
                                ? [
                                    {
                                      id: 'restore',
                                      label: 'Khôi phục môn học',
                                      icon: <IconRestore size={14} />,
                                      onClick: () => void handleRestore(c),
                                    },
                                  ]
                                : [
                                    {
                                      id: 'delete',
                                      label: c.classes_count > 0 ? 'Lưu trữ môn' : 'Xóa môn',
                                      icon: c.classes_count > 0 ? <IconArchiveBox size={14} /> : <IconTrash size={14} />,
                                      tone: 'danger' as const,
                                      onClick: () => setDeleteTarget(c),
                                    },
                                  ]),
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
      )}

      {/* SlideOverDrawer chi tiết môn học */}
      {activeCourse && (
        <SlideOverDrawer
          title={activeCourse.title}
          subtitle={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <CodeChip>{activeCourse.code}</CodeChip>
              <span>{activeCourse.subject || 'Môn cá nhân'}</span>
            </span>
          }
          width={560}
          onClose={() => setActiveCourseId(null)}
          footer={
            <>
              <Btn
                variant="secondary"
                icon={<IconEdit size={14} />}
                onClick={() => setEditorTarget(activeCourse)}
              >
                Sửa môn
              </Btn>
              <Btn
                variant="primary"
                icon={<IconPlus size={14} />}
                onClick={() => nav(`/personal/classes?course_id=${encodeURIComponent(activeCourse.id)}&create=1`)}
              >
                Mở lớp môn này
              </Btn>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <SegmentedControl<DrawerTab>
              size="sm"
              fullWidth
              ariaLabel="Mục chi tiết môn học"
              value={drawerTab}
              onChange={setDrawerTab}
              options={[
                { value: 'info', label: 'Thông tin môn' },
                { value: 'classes', label: 'Lớp đang gắn', count: activeCourseClasses.length },
              ]}
            />

            {drawerTab === 'info' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <dl className="p-cls-info-grid">
                  <div className="p-cls-info-item">
                    <dt>Mã môn</dt>
                    <dd>
                      <CodeChip>{activeCourse.code}</CodeChip>
                    </dd>
                  </div>
                  <div className="p-cls-info-item">
                    <dt>Trạng thái</dt>
                    <dd>
                      <Tone tone={activeCourse.status === 'ARCHIVED' ? 'muted' : 'success'}>
                        {activeCourse.status === 'ARCHIVED' ? 'Đã lưu trữ' : 'Đang dùng'}
                      </Tone>
                    </dd>
                  </div>
                  <div className="p-cls-info-item">
                    <dt>Lĩnh vực</dt>
                    <dd>{activeCourse.subject || 'Chưa phân loại'}</dd>
                  </div>
                  <div className="p-cls-info-item">
                    <dt>Thời lượng</dt>
                    <dd className="tabular-nums">
                      {(activeCourse.theory_periods || 0) + (activeCourse.practice_periods || 0)} tiết ({activeCourse.theory_periods} LT · {activeCourse.practice_periods} TH)
                    </dd>
                  </div>
                  <div className="p-cls-info-item p-cls-info-item--wide">
                    <dt>Mô tả</dt>
                    <dd style={{ fontWeight: 400 }}>
                      {activeCourse.description || 'Chưa có mô tả cho môn học này.'}
                    </dd>
                  </div>
                  <div className="p-cls-info-item p-cls-info-item--wide">
                    <dt>Mục tiêu đầu ra</dt>
                    <dd style={{ fontWeight: 400 }}>
                      {activeCourse.objectives || 'Chưa cập nhật mục tiêu đầu ra.'}
                    </dd>
                  </div>
                </dl>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Link
                    className="t-btn t-btn--secondary t-btn--small"
                    to={`/personal/lessons?subject=${encodeURIComponent(activeCourse.subject || activeCourse.title)}`}
                  >
                    Mở bài giảng liên quan ({activeCourse.lessons_count})
                  </Link>
                  {activeCourse.status === 'ARCHIVED' ? (
                    <Btn
                      variant="secondary"
                      small
                      icon={<IconRestore size={14} />}
                      onClick={() => void handleRestore(activeCourse)}
                    >
                      Khôi phục môn học
                    </Btn>
                  ) : (
                    <Btn
                      variant="danger"
                      small
                      icon={activeCourse.classes_count > 0 ? <IconArchiveBox size={14} /> : <IconTrash size={14} />}
                      onClick={() => setDeleteTarget(activeCourse)}
                    >
                      {activeCourse.classes_count > 0 ? 'Lưu trữ môn học' : 'Xóa môn học'}
                    </Btn>
                  )}
                </div>
              </div>
            )}

            {drawerTab === 'classes' && (
              activeCourseClasses.length === 0 ? (
                <EmptyState
                  title="Chưa có lớp nào gắn môn này"
                  text="Mở lớp mới để quản lý học viên và lên lịch giảng dạy theo môn học này."
                  action={
                    <Btn
                      variant="primary"
                      icon={<IconPlus size={14} />}
                      onClick={() => nav(`/personal/classes?course_id=${encodeURIComponent(activeCourse.id)}&create=1`)}
                    >
                      Mở lớp cho môn này
                    </Btn>
                  }
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {activeCourseClasses.map((cls) => (
                    <div key={cls.id} className="p-cls-drawer-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 13.5 }}>{cls.title}</strong>
                          <CodeChip>{cls.code}</CodeChip>
                        </div>
                        <div className="t-small t-muted tabular-nums" style={{ marginTop: 3 }}>
                          {cls.student_count} học viên · {cls.sessions_count} buổi học
                        </div>
                      </div>
                      <Btn
                        small
                        variant="secondary"
                        onClick={() => nav(`/personal/classes?class_id=${encodeURIComponent(cls.id)}`)}
                      >
                        Mở lớp
                      </Btn>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        </SlideOverDrawer>
      )}

      {editorTarget && (
        <CourseModal
          initial={editorTarget === 'NEW' ? null : editorTarget}
          onClose={closeEditor}
          onSaved={() => {
            closeEditor();
            req.reload();
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={deleteTarget.classes_count > 0 ? 'Lưu trữ môn học?' : 'Xóa môn học?'}
          message={
            deleteTarget.classes_count > 0
              ? `Môn "${deleteTarget.title}" đang gắn với ${deleteTarget.classes_count} lớp học nên sẽ được chuyển sang trạng thái lưu trữ để bảo toàn lịch sử. Bạn có thể khôi phục bất cứ lúc nào.`
              : `Bạn có chắc muốn xóa vĩnh viễn môn "${deleteTarget.title}"? Hành động này không thể hoàn tác.`
          }
          confirmLabel={deleteTarget.classes_count > 0 ? 'Lưu trữ' : 'Xóa môn'}
          danger
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
};

const CourseModal: React.FC<{
  initial: PersonalCourseItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ initial, onClose, onSaved }) => {
  const toast = useToast();
  const [title, setTitle] = useState(initial?.title || '');
  const [code, setCode] = useState(initial?.code || '');
  const [subject, setSubject] = useState(initial?.subject || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [objectives, setObjectives] = useState(initial?.objectives || '');
  const [theory, setTheory] = useState(String(initial?.theory_periods ?? 0));
  const [practice, setPractice] = useState(String(initial?.practice_periods ?? 0));
  const [saving, setSaving] = useState(false);

  const totalPeriods = Math.max(0, Number(theory || 0) || 0) + Math.max(0, Number(practice || 0) || 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast({ tone: 'error', title: 'Vui lòng nhập tên môn học' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        code: code.trim() || undefined,
        subject: subject.trim() || undefined,
        description: description.trim(),
        objectives: objectives.trim(),
        theory_periods: Number(theory || 0),
        practice_periods: Number(practice || 0),
      };
      if (initial) {
        await personalApi.updateCourse(initial.id, payload);
        toast({ tone: 'success', title: 'Đã cập nhật môn học' });
      } else {
        await personalApi.createCourse(payload);
        toast({ tone: 'success', title: 'Đã tạo môn học mới' });
      }
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được môn học', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={initial ? 'Chỉnh sửa môn học' : 'Tạo môn học mới'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={saving}>
            Hủy
          </Btn>
          <Btn variant="primary" loading={saving} onClick={(e) => void submit(e)}>
            {initial ? 'Lưu thay đổi' : 'Tạo môn học'}
          </Btn>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Tên môn học" required>
          <input
            className="t-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="vd: Toán 12, TOEIC Listening, Tiếng Nhật N5"
            autoFocus
            required
          />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="Mã môn (tùy chọn)">
            <input
              className="t-input"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Tự sinh nếu để trống"
            />
          </Field>
          <Field label="Nhóm / Lĩnh vực">
            <input
              className="t-input"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="vd: Ngoại ngữ, Tin học"
            />
          </Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="Số tiết lý thuyết">
            <NumberInput
              className="t-input tabular-nums"
              allowDecimal={false}
              value={theory}
              onChange={(e) => setTheory(e.target.value)}
              min={0}
            />
          </Field>
          <Field label="Số tiết thực hành">
            <NumberInput
              className="t-input tabular-nums"
              allowDecimal={false}
              value={practice}
              onChange={(e) => setPractice(e.target.value)}
              min={0}
            />
          </Field>
        </div>
        <div className="t-small t-muted tabular-nums" style={{ marginTop: -6 }}>
          Tổng cộng: <strong>{totalPeriods} tiết</strong>
        </div>
        <Field label="Mô tả ngắn">
          <textarea
            className="t-input"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Nội dung tổng quan của môn học..."
          />
        </Field>
        <Field label="Mục tiêu đầu ra (tùy chọn)">
          <textarea
            className="t-input"
            rows={2}
            value={objectives}
            onChange={(e) => setObjectives(e.target.value)}
            placeholder="Học viên đạt được gì sau khi hoàn thành..."
          />
        </Field>
      </form>
    </Modal>
  );
};
