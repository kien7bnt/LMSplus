import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClassSummary, masterApi, teachingApi } from '../../api';
import { IconEdit, IconEye, IconPlus, IconTrash } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import {
  Badge,
  Btn,
  CodeChip,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  FilterChipBar,
  Loading,
  PageHeader,
  Pagination,
  SearchInput,
  ViewModeToggle,
  errMsg,
  fmtDate,
  useAsync,
  useDebounced,
  useToast,
} from '../../ui';
import { EditClassModal } from './ClassFormModal';

const CLASS_STATUS_SEGMENTS: SelectOption[] = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'ACTIVE', label: 'Đang học' },
  { value: 'UPCOMING', label: 'Sắp diễn ra' },
  { value: 'DRAFT', label: 'Bản nháp' },
  { value: 'COMPLETED', label: 'Đã kết thúc' },
];

export const ClassListPage: React.FC = () => {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') || '');
  const dq = useDebounced(q);
  const status = sp.get('status') || '';
  const courseId = sp.get('course_id') || '';
  const cohortId = sp.get('cohort_id') || '';
  const focusAssessment = sp.get('focus') === 'assessment';
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const [editing, setEditing] = useState<ClassSummary | null>(null);
  const [deleting, setDeleting] = useState<ClassSummary | null>(null);
  const [pageSize, setPageSize] = useState(12);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  const changeViewMode = (next: 'table' | 'grid') => {
    setViewMode(next);
  };

  const meReq = useAsync(() => teachingApi.me(), []);
  const coursesReq = useAsync(() => teachingApi.courses({ page_size: 100 }), []);
  const cohortsReq = useAsync(() => masterApi.listCohorts({ status: 'ALL', page_size: 100 }), []);
  const listReq = useAsync(
    () =>
      teachingApi.classes({
        q: dq || undefined,
        status: status || undefined,
        course_id: courseId || undefined,
        cohort_id: cohortId || undefined,
        page,
        page_size: pageSize,
      }),
    [dq, status, courseId, cohortId, page, pageSize]
  );

  const updateParam = (key: string, val: string) => {
    const next = new URLSearchParams(sp);
    if (val) next.set(key, val);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setSp(next, { replace: true });
  };

  const resetFilters = () => {
    setQ('');
    const next = new URLSearchParams(sp);
    next.delete('q');
    next.delete('status');
    next.delete('course_id');
    next.delete('cohort_id');
    next.delete('page');
    setSp(next, { replace: true });
  };

  const cohortFilterOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Tất cả khóa học' },
      ...(cohortsReq.data?.items || []).map((ch) => ({ value: ch.id, code: ch.code, label: ch.title })),
    ],
    [cohortsReq.data?.items]
  );

  const courseFilterOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Tất cả môn học' },
      ...(coursesReq.data?.items || []).map((c) => ({ value: c.id, code: c.code, label: c.title })),
    ],
    [coursesReq.data?.items]
  );

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    try {
      await teachingApi.deleteClass(deleting.id);
      toast({ tone: 'success', title: 'Đã xóa lớp môn học', detail: `${deleting.code} · ${deleting.title}` });
      setDeleting(null);
      listReq.reload();
    } catch (e) {
      toast({ tone: 'error', title: 'Không thể xóa lớp môn học', detail: errMsg(e) });
    }
  };

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (dq.trim()) chips.push({ key: 'q', label: 'Từ khóa', valueLabel: dq.trim(), onRemove: () => { setQ(''); updateParam('q', ''); } });
    if (cohortId) {
      const opt = cohortFilterOptions.find((o) => o.value === cohortId);
      chips.push({ key: 'cohort', label: 'Khóa học', valueLabel: opt?.label || cohortId, onRemove: () => updateParam('cohort_id', '') });
    }
    if (courseId) {
      const opt = courseFilterOptions.find((o) => o.value === courseId);
      chips.push({ key: 'course', label: 'Môn học', valueLabel: opt?.label || courseId, onRemove: () => updateParam('course_id', '') });
    }
    if (status) {
      const lbl = CLASS_STATUS_SEGMENTS.find((s) => s.value === status)?.label || status;
      chips.push({ key: 'status', label: 'Trạng thái', valueLabel: lbl, onRemove: () => updateParam('status', '') });
    }
    return chips;
  }, [dq, cohortId, courseId, status, cohortFilterOptions, courseFilterOptions]);

  const hasFilters = activeChips.length > 0;

  return (
    <div className="t-page">
      <PageHeader
        title={focusAssessment ? 'Kiểm tra, Bài tập & Bảng điểm' : 'Quản lý lớp môn học'}
        subtitle={listReq.data ? `Tổng ${listReq.data.total.toLocaleString('vi-VN')} lớp môn` : undefined}
      />

      <div className="trn-filter-row">
        <div className="trn-filter-row__search">
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              updateParam('q', v);
            }}
            placeholder="Tìm theo mã lớp, tên lớp, môn học…"
            label="Tìm kiếm theo mã lớp, tên lớp hoặc môn học"
          />
        </div>
        <div className="trn-filter-row__select">
          <SearchableSelect
            value={status}
            onChange={(val) => updateParam('status', val)}
            options={CLASS_STATUS_SEGMENTS}
            searchable={false}
            placeholder="Trạng thái"
            ariaLabel="Lọc theo trạng thái lớp môn học"
          />
        </div>
        <div className="trn-filter-row__select" style={{ flex: '1 1 240px', maxWidth: 320 }}>
          <SearchableSelect
            value={cohortId}
            onChange={(val) => updateParam('cohort_id', val)}
            options={cohortFilterOptions}
            placeholder="Khóa học"
            searchPlaceholder="Tìm khóa học theo mã hoặc tên..."
            ariaLabel="Lọc theo khóa học"
          />
        </div>
        <div className="trn-filter-row__select" style={{ flex: '1 1 240px', maxWidth: 320 }}>
          <SearchableSelect
            value={courseId}
            onChange={(val) => updateParam('course_id', val)}
            options={courseFilterOptions}
            placeholder="Môn học"
            searchPlaceholder="Tìm môn học theo mã hoặc tên..."
            ariaLabel="Lọc theo môn học"
          />
        </div>
        <div className="trn-filter-row__end">
          <FilterChipBar
            inline
            chips={activeChips}
            onResetAll={resetFilters}
          />
          {!focusAssessment && <ViewModeToggle mode={viewMode} onChange={changeViewMode} />}
        </div>
      </div>

      {listReq.loading && !listReq.data && <Loading rows={4} />}
      {listReq.error && <ErrorState error={listReq.error} onRetry={listReq.reload} />}
      {!listReq.loading && !listReq.error && listReq.data && (
        <>
          {listReq.data.items.length === 0 ? (
            <EmptyState
              title={hasFilters ? 'Không có lớp môn học phù hợp bộ lọc' : 'Chưa có lớp môn học nào'}
              text={
                hasFilters
                  ? 'Thử đổi từ khóa hoặc đặt lại bộ lọc phía trên.'
                  : 'Lớp môn học được tự động sinh tương ứng từng môn khi khởi tạo Khóa học từ Khung chương trình đã ban hành.'
              }
              action={
                hasFilters ? (
                  <Btn variant="secondary" onClick={resetFilters}>Đặt lại bộ lọc</Btn>
                ) : !focusAssessment ? (
                  <Link className="t-btn t-btn--primary" to="/teaching/cohorts">
                    <IconPlus size={16} /> Đi tới Tạo khóa học
                  </Link>
                ) : undefined
              }
            />
          ) : !focusAssessment && viewMode === 'grid' ? (
            <>
              <div className="trn-card-grid" aria-busy={listReq.loading}>
                {listReq.data.items.map((cls) => {
                  const primary = cls.staff.find((s) => s.staff_role === 'PRIMARY_INSTRUCTOR');
                  const canManage = cls.capabilities ? cls.capabilities.can_manage_class : Boolean(meReq.data?.can_create_class);
                  const isUnused = cls.status === 'DRAFT' || (cls.student_count === 0 && cls.sessions_total === 0);
                  const isCohortLinked = Boolean(cls.cohort_id || cls.cohort?.id);
                  const canDelete = canManage && isUnused && !isCohortLinked;

                  return (
                    <article key={cls.id} className="trn-entity-card trn-entity-card--compact edu-card-hover">
                      <div>
                        <div className="trn-entity-card__top">
                          <div className="trn-entity-card__head-left">
                            <CodeChip>{cls.code}</CodeChip>
                          </div>
                          <div className="trn-card-front-action trn-entity-card__actions">
                            <Badge kind="class" value={cls.status} />
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  className="t-icon-action"
                                  onClick={() => setEditing(cls)}
                                  aria-label={`Chỉnh sửa lớp ${cls.code}`}
                                  title="Chỉnh sửa lớp môn học"
                                >
                                  <IconEdit size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="t-icon-action t-icon-action--danger"
                                  disabled={!canDelete}
                                  onClick={() => setDeleting(cls)}
                                  aria-label={`Xóa lớp ${cls.code}`}
                                  title={
                                    isCohortLinked
                                      ? 'Lớp đồng bộ từ Khóa học — hãy quản lý tại Khóa học'
                                      : canDelete
                                        ? 'Xóa lớp môn học'
                                        : 'Chỉ xóa được lớp nháp hoặc chưa có học viên / buổi học'
                                  }
                                >
                                  <IconTrash size={15} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <h3 className="trn-entity-card__title">
                          <Link to={`/teaching/classes/${cls.id}`} className="trn-stretched-link">
                            {cls.title}
                          </Link>
                        </h3>
                        <p className="trn-entity-card__desc">
                          {cls.course ? `${cls.course.code} · ${cls.course.title}` : 'Chưa gắn môn học'}
                          {primary?.full_name ? ` · GV: ${primary.full_name}` : ''}
                        </p>
                      </div>

                      <div className="trn-entity-card__meta">
                        <div className="trn-entity-card__stats">
                          <span><strong>{cls.student_count}</strong>{cls.max_students ? `/${cls.max_students}` : ''} HV</span>
                          <span>·</span>
                          <span><strong>{cls.sessions_done}/{cls.sessions_total}</strong> buổi</span>
                        </div>
                        {cls.cohort && (
                          <span
                            className="t-muted"
                            title={cls.cohort.title}
                            style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          >
                            {cls.cohort.title}
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
              <Pagination
                page={listReq.data.page}
                pageSize={listReq.data.page_size}
                total={listReq.data.total}
                plain
                itemLabel="lớp môn học"
                alwaysShow
                onChange={(p) => updateParam('page', String(p))}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  updateParam('page', '1');
                }}
              />
            </>
          ) : (
            <div className="t-table-card" aria-busy={listReq.loading}>
              <div className="t-table-wrap t-class-list-wrap">
                <table
                  className="t-table t-course-table t-sub-compact t-class-list-table"
                  style={{ tableLayout: 'fixed', width: '100%', minWidth: focusAssessment ? 1320 : 1220 }}
                >
                  <colgroup>
                    {focusAssessment ? (
                      <>
                        <col style={{ width: '9%' }} />
                        <col style={{ width: '15%' }} />
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '9%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '6%' }} />
                        <col style={{ width: '6%' }} />
                        <col style={{ width: '8%' }} />
                        <col style={{ width: '22%' }} />
                      </>
                    ) : (
                      <>
                        <col style={{ width: '8%' }} />
                        <col style={{ width: '17%' }} />
                        <col style={{ width: '16%' }} />
                        <col style={{ width: '13%' }} />
                        <col style={{ width: '16%' }} />
                        <col style={{ width: '6%' }} />
                        <col style={{ width: '6%' }} />
                        <col style={{ width: '8%' }} />
                        <col style={{ width: '10%' }} />
                      </>
                    )}
                  </colgroup>
                  <thead>
                    <tr>
                      <th className="t-code-col">Mã lớp</th>
                      <th>Tên lớp &amp; Môn học</th>
                      <th>Khóa học</th>
                      <th>Giảng viên</th>
                      <th className="t-date-col">Thời gian</th>
                      <th className="t-num-col">Học viên</th>
                      <th className="t-num-col">Buổi học</th>
                      <th>Trạng thái</th>
                      <th className="t-actions-col t-padding-actions">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listReq.data.items.map((cls) => {
                      const primary = cls.staff.find((s) => s.staff_role === 'PRIMARY_INSTRUCTOR');
                      const canManage = cls.capabilities ? cls.capabilities.can_manage_class : Boolean(meReq.data?.can_create_class);
                      const isUnused = cls.status === 'DRAFT' || (cls.student_count === 0 && cls.sessions_total === 0);
                      const isCohortLinked = Boolean(cls.cohort_id || cls.cohort?.id);
                      const canDelete = canManage && isUnused && !isCohortLinked;
                      const courseSubtitle = cls.course ? `${cls.course.code} · ${cls.course.title}` : '';
                      return (
                        <tr key={cls.id}>
                          <td className="t-code-col" style={{ fontSize: 13 }}>{cls.code}</td>
                          <td style={{ fontSize: 13 }}>
                            <div className="trn-cell-stack" style={{ minWidth: 0, maxWidth: '100%' }}>
                              <Link
                                to={`/teaching/classes/${cls.id}`}
                                className="t-course-table__link"
                                style={{
                                  fontSize: 13,
                                  display: 'block',
                                  maxWidth: '100%',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={cls.title}
                              >
                                <strong>{cls.title}</strong>
                              </Link>
                              {courseSubtitle && (
                                <div
                                  className="t-muted"
                                  title={courseSubtitle}
                                  style={{
                                    fontSize: 11,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    maxWidth: '100%',
                                  }}
                                >
                                  {courseSubtitle}
                                </div>
                              )}
                            </div>
                          </td>
                          <td style={{ fontSize: 13 }}>
                            {cls.cohort ? (
                              <Link
                                className="t-course-table__link"
                                to={`/teaching/cohorts/${cls.cohort.id}`}
                                title={`${cls.cohort.code} · ${cls.cohort.title}`}
                                style={{
                                  fontSize: 13,
                                  display: 'block',
                                  maxWidth: '100%',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {cls.cohort.title}
                              </Link>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td
                            style={{
                              fontSize: 13,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={primary?.full_name || undefined}
                          >
                            {primary?.full_name || '—'}
                          </td>
                          <td className="t-date-col tabular-nums" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                            {cls.start_date || cls.end_date
                              ? [cls.start_date ? fmtDate(cls.start_date) : '', cls.end_date ? fmtDate(cls.end_date) : '']
                                  .filter(Boolean)
                                  .join(' - ')
                              : '—'}
                          </td>
                          <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>
                            {cls.student_count}
                            {cls.max_students ? `/${cls.max_students}` : ''}
                          </td>
                          <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>
                            {cls.sessions_done}/{cls.sessions_total}
                          </td>
                          <td style={{ fontSize: 12 }}><Badge kind="class" value={cls.status} /></td>
                          <td className="t-actions-col">
                            <div className="t-course-row-actions">
                              {focusAssessment ? (
                                <>
                                  <Link
                                    to={`/teaching/classes/${cls.id}`}
                                    className="t-icon-action"
                                    aria-label={`Xem chi tiết lớp ${cls.code}`}
                                    title="Xem chi tiết lớp môn học"
                                  >
                                    <IconEye size={16} />
                                  </Link>
                                  <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/classes/${cls.id}?tab=exams`}>
                                    Kiểm tra
                                  </Link>
                                  <Link className="t-btn t-btn--small" to={`/teaching/classes/${cls.id}?tab=assignments`}>
                                    Bài tập
                                  </Link>
                                  <Link className="t-btn t-btn--small" to={`/teaching/classes/${cls.id}?tab=gradebook`}>
                                    Bảng điểm
                                  </Link>
                                </>
                              ) : (
                                <>
                                  <Link
                                    to={`/teaching/classes/${cls.id}`}
                                    className="t-icon-action"
                                    aria-label={`Xem chi tiết lớp ${cls.code}`}
                                    title="Xem chi tiết lớp môn học"
                                  >
                                    <IconEye size={16} />
                                  </Link>
                                  <button
                                    type="button"
                                    className="t-icon-action"
                                    disabled={!canManage}
                                    onClick={() => setEditing(cls)}
                                    aria-label={`Chỉnh sửa lớp ${cls.code}`}
                                    title={canManage ? 'Chỉnh sửa lớp môn học' : 'Bạn không có quyền chỉnh sửa lớp này'}
                                  >
                                    <IconEdit size={16} />
                                  </button>
                                  <button
                                    type="button"
                                    className="t-icon-action t-icon-action--danger"
                                    disabled={!canDelete}
                                    onClick={() => setDeleting(cls)}
                                    aria-label={`Xóa lớp ${cls.code}`}
                                    title={
                                      !canManage
                                        ? 'Bạn không có quyền xóa lớp này'
                                        : isCohortLinked
                                          ? 'Lớp đồng bộ 1-1 theo Khung chương trình trong Khóa học (xóa hoặc lưu trữ tại Khóa học)'
                                          : !isUnused
                                            ? 'Không thể xóa lớp môn học đã có học viên hoặc buổi học'
                                            : 'Xóa lớp môn học chưa sử dụng'
                                    }
                                  >
                                    <IconTrash size={16} />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={listReq.data.page}
                pageSize={listReq.data.page_size}
                total={listReq.data.total}
                itemLabel="lớp môn học"
                alwaysShow
                onChange={(p) => updateParam('page', String(p))}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  updateParam('page', '1');
                }}
              />
            </div>
          )}
        </>
      )}

      {editing && (
        <EditClassModal
          initial={editing}
          canPickInstructor={Boolean(meReq.data?.can_pick_instructor)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            listReq.reload();
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Xác nhận xóa lớp môn học"
          message={`Bạn có chắc muốn xóa lớp môn học "${deleting.code} — ${deleting.title}"? Chỉ các lớp ở trạng thái Bản nháp hoặc chưa sử dụng mới được xóa và thao tác này không thể hoàn tác.`}
          confirmLabel="Xóa lớp"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={handleConfirmDelete}
        />
      )}
    </div>
  );
};
