import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Course, DepartmentItem, teachingApi } from '../../api';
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
  label,
  useAsync,
  useDebounced,
  useToast,
} from '../../ui';
import { CourseCreateWizardModal } from './CourseCreateWizardModal';
import { CourseFormModal } from './CourseFormModal';

const STATUS_SEGMENTS: SelectOption[] = [
  { value: '', label: 'Đang dùng' },
  { value: 'DRAFT', label: 'Bản nháp' },
  { value: 'PUBLISHED', label: 'Đã xuất bản' },
  { value: 'INACTIVE', label: 'Ngừng hoạt động' },
  { value: 'ALL', label: 'Tất cả trạng thái' },
];

const VERSION_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'Tất cả phiên bản' },
  { value: 'DRAFT', label: 'Đang biên soạn' },
  { value: 'PENDING_APPROVAL', label: 'Chờ duyệt' },
  { value: 'PUBLISHED', label: 'Đã ban hành' },
  { value: 'DEPRECATED', label: 'Ngừng áp dụng' },
];

function formatCourseInstructors(c: Course): { display: string; extraCount: number; full: string } {
  const authors =
    Array.isArray(c.author_instructors) && c.author_instructors.length > 0
      ? c.author_instructors.filter((u) => u?.full_name)
      : c.instructor_name
        ? [{ id: c.instructor_id, code: '', full_name: c.instructor_name }]
        : [];
  const authorIds = new Set(authors.map((u) => u.id).filter(Boolean));
  const classTeachers = (Array.isArray(c.teaching_instructors) ? c.teaching_instructors : []).filter(
    (u) => u?.full_name && (!u.id || !authorIds.has(u.id))
  );
  const allNames = [...authors, ...classTeachers].map((u) => u.full_name);
  if (allNames.length === 0) return { display: '—', extraCount: 0, full: 'Chưa phân công' };

  const tooltipParts: string[] = [];
  if (authors.length > 0) tooltipParts.push(`Phụ trách/Biên soạn: ${authors.map((u) => u.full_name).join(', ')}`);
  if (classTeachers.length > 0) tooltipParts.push(`Đứng lớp: ${classTeachers.map((u) => u.full_name).join(', ')}`);
  const full = tooltipParts.join(' · ') || allNames.join(', ');

  if (allNames.length === 1) return { display: allNames[0], extraCount: 0, full };
  if (allNames.length === 2) return { display: `${allNames[0]}, ${allNames[1]}`, extraCount: 0, full };
  return { display: `${allNames[0]}, ${allNames[1]}`, extraCount: allNames.length - 2, full };
}

function getPrimaryDepartment(c: Course, deptNameById: Map<string, string>): string {
  const rels = Array.isArray(c.department_relations) ? c.department_relations : [];
  const ownerRel = rels.find((r) => r.relation_type === 'OWNER');
  return (
    c.department_name ||
    ownerRel?.department_name ||
    (c.department_id ? deptNameById.get(c.department_id) : '') ||
    ''
  );
}

export const CourseListPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const toast = useToast();

  const [q, setQ] = useState(params.get('q') || '');
  const dq = useDebounced(q);
  const [departmentId, setDepartmentId] = useState('');
  const [instructorId, setInstructorId] = useState('');
  const [status, setStatus] = useState('');
  const [versionFilter, setVersionFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  const [depts, setDepts] = useState<DepartmentItem[]>([]);
  const [instructors, setInstructors] = useState<Array<{ id: string; code: string; full_name: string }>>([]);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [deletingCourse, setDeletingCourse] = useState<Course | null>(null);

  const changeViewMode = (next: 'table' | 'grid') => {
    setViewMode(next);
  };

  const me = useAsync(() => teachingApi.me(), []);
  const { data, error, loading, reload } = useAsync(
    () =>
      teachingApi.courses({
        q: dq,
        department_id: departmentId,
        instructor_id: instructorId,
        status,
        lifecycle_status: versionFilter || undefined,
        sort: 'title_asc',
        page,
        page_size: pageSize,
      }),
    [dq, departmentId, instructorId, status, versionFilter, page, pageSize]
  );

  useEffect(() => {
    teachingApi.listDepartments().then((r) => setDepts(r.items || [])).catch(() => setDepts([]));
    teachingApi.users('INSTRUCTOR').then((r) => setInstructors(r.items || [])).catch(() => setInstructors([]));
  }, []);

  const deptNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of depts) m.set(d.id, d.name);
    return m;
  }, [depts]);

  const deptOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Tất cả đơn vị' },
      ...depts.map((d) => ({
        value: d.id,
        code: d.code,
        label: d.name,
      })),
    ],
    [depts]
  );

  const instructorOptions = useMemo<SelectOption[]>(() => {
    const byId = new Map<string, SelectOption>();
    for (const u of instructors) {
      if (u?.id) {
        byId.set(u.id, { value: u.id, code: u.code, label: u.full_name });
      }
    }
    for (const c of data?.items || []) {
      for (const u of [...(c.author_instructors || []), ...(c.teaching_instructors || [])]) {
        if (u?.id && !byId.has(u.id)) {
          byId.set(u.id, { value: u.id, code: u.code, label: u.full_name });
        }
      }
    }
    return [{ value: '', label: 'Tất cả giảng viên' }, ...Array.from(byId.values())];
  }, [instructors, data]);

  const showCreate = params.get('new') === '1';
  const closeCreate = () => {
    params.delete('new');
    setParams(params, { replace: true });
  };

  const handleConfirmDelete = async () => {
    if (!deletingCourse) return;
    try {
      await teachingApi.deleteCourse(deletingCourse.id);
      toast({ tone: 'success', title: 'Đã xóa môn học', detail: `${deletingCourse.code} · ${deletingCourse.title}` });
      setDeletingCourse(null);
      reload();
    } catch (e) {
      toast({ tone: 'error', title: 'Không thể xóa môn học', detail: errMsg(e) });
    }
  };

  const resetFilters = () => {
    setQ('');
    setDepartmentId('');
    setInstructorId('');
    setStatus('');
    setVersionFilter('');
    setPage(1);
  };

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (dq.trim()) chips.push({ key: 'q', label: 'Từ khóa', valueLabel: dq.trim(), onRemove: () => { setQ(''); setPage(1); } });
    if (departmentId) {
      chips.push({ key: 'dept', label: 'Đơn vị', valueLabel: deptNameById.get(departmentId) || departmentId, onRemove: () => { setDepartmentId(''); setPage(1); } });
    }
    if (instructorId) {
      const opt = instructorOptions.find((o) => o.value === instructorId);
      chips.push({ key: 'instr', label: 'Giảng viên', valueLabel: opt?.label || instructorId, onRemove: () => { setInstructorId(''); setPage(1); } });
    }
    if (status) {
      const lbl = STATUS_SEGMENTS.find((s) => s.value === status)?.label || status;
      chips.push({ key: 'status', label: 'Trạng thái', valueLabel: lbl, onRemove: () => { setStatus(''); setPage(1); } });
    }
    if (versionFilter) {
      const lbl = VERSION_FILTER_OPTIONS.find((v) => v.value === versionFilter)?.label || versionFilter;
      chips.push({ key: 'ver', label: 'Phiên bản', valueLabel: lbl, onRemove: () => { setVersionFilter(''); setPage(1); } });
    }
    return chips;
  }, [dq, departmentId, instructorId, status, versionFilter, deptNameById, instructorOptions]);

  const hasFilters = activeChips.length > 0;

  return (
    <div className="t-page">
      <PageHeader
        title="Quản lý môn học"
        subtitle={data ? `Tổng ${data.total.toLocaleString('vi-VN')} môn học` : undefined}
        actions={
          me.data?.can_create_course ? (
            <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setParams({ new: '1' })}>
              Tạo môn học
            </Btn>
          ) : undefined
        }
      />

      <div className="trn-filter-row">
        <div className="trn-filter-row__search">
          <SearchInput
            value={q}
            onChange={(v) => { setQ(v); setPage(1); }}
            placeholder="Tìm theo tên hoặc mã môn..."
            label="Tìm kiếm theo tên hoặc mã môn"
          />
        </div>
        <div className="trn-filter-row__select">
          <SearchableSelect
            value={status}
            onChange={(val) => {
              setStatus(val);
              setPage(1);
            }}
            options={STATUS_SEGMENTS}
            searchable={false}
            placeholder="Trạng thái"
            ariaLabel="Lọc theo trạng thái môn học"
          />
        </div>
        <div className="trn-filter-row__select">
          <SearchableSelect
            value={departmentId}
            onChange={(val) => { setDepartmentId(val); setPage(1); }}
            options={deptOptions}
            placeholder="Đơn vị"
            searchPlaceholder="Tìm đơn vị theo mã hoặc tên..."
            ariaLabel="Lọc theo đơn vị"
          />
        </div>
        <div className="trn-filter-row__select">
          <SearchableSelect
            value={instructorId}
            onChange={(val) => { setInstructorId(val); setPage(1); }}
            options={instructorOptions}
            placeholder="Giảng viên"
            searchPlaceholder="Tìm giảng viên theo mã hoặc tên..."
            ariaLabel="Lọc theo giảng viên"
          />
        </div>
        <div className="trn-filter-row__select">
          <SearchableSelect
            value={versionFilter}
            onChange={(val) => { setVersionFilter(val); setPage(1); }}
            options={VERSION_FILTER_OPTIONS}
            searchable={false}
            placeholder="Phiên bản"
            ariaLabel="Lọc theo phiên bản"
          />
        </div>
        <div className="trn-filter-row__end">
          <FilterChipBar
            inline
            chips={activeChips}
            onResetAll={resetFilters}
          />
          <ViewModeToggle mode={viewMode} onChange={changeViewMode} />
        </div>
      </div>

      {loading && !data && <Loading rows={4} />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && data.items.length === 0 && (
        <EmptyState
          title={hasFilters ? 'Không có môn học phù hợp bộ lọc' : 'Chưa có môn học nào'}
          text={hasFilters ? 'Thử đổi từ khóa hoặc đặt lại bộ lọc phía trên.' : 'Tạo môn học đầu tiên để bắt đầu xây dựng chương trình và bài giảng.'}
          action={
            hasFilters ? (
              <Btn variant="secondary" onClick={resetFilters}>Đặt lại bộ lọc</Btn>
            ) : me.data?.can_create_course ? (
              <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setParams({ new: '1' })}>
                Tạo môn học
              </Btn>
            ) : undefined
          }
        />
      )}

      {data && data.items.length > 0 && viewMode === 'grid' && (
        <>
          <div className="trn-card-grid" aria-busy={loading}>
            {data.items.map((c) => {
              const instr = formatCourseInstructors(c);
              const primaryDept = getPrimaryDepartment(c, deptNameById);
              const lifecycle = c.lifecycle_status || (c.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT');
              const canDelete = c.classes_count === 0 && c.can_manage !== false && c.can_delete !== false;

              return (
                <article key={c.id} className="trn-entity-card trn-entity-card--compact edu-card-hover">
                  <div>
                    <div className="trn-entity-card__top">
                      <div className="trn-entity-card__head-left">
                        <CodeChip>{c.code}</CodeChip>
                      </div>
                      <div className="trn-card-front-action trn-entity-card__actions">
                        <Badge kind="course" value={c.status} />
                        <button
                          type="button"
                          className="t-icon-action"
                          disabled={c.can_manage === false}
                          onClick={() => setEditingCourse(c)}
                          aria-label={`Chỉnh sửa môn học ${c.title}`}
                          title="Chỉnh sửa môn học"
                        >
                          <IconEdit size={15} />
                        </button>
                        <button
                          type="button"
                          className="t-icon-action t-icon-action--danger"
                          disabled={!canDelete}
                          onClick={() => setDeletingCourse(c)}
                          aria-label={`Xóa môn học ${c.title}`}
                          title={
                            c.classes_count > 0
                              ? 'Không thể xóa môn học đã đưa vào sử dụng cho lớp học'
                              : (c.can_manage === false || c.can_delete === false)
                                ? 'Bạn không có quyền xóa môn học này'
                                : 'Xóa môn học'
                          }
                        >
                          <IconTrash size={15} />
                        </button>
                      </div>
                    </div>

                    <h3 className="trn-entity-card__title">
                      <Link to={`/teaching/courses/${c.id}`} className="trn-stretched-link">
                        {c.title}
                      </Link>
                    </h3>
                    <p className="trn-entity-card__desc" title={instr.full}>
                      {instr.display}{instr.extraCount > 0 ? ` +${instr.extraCount}` : ''}
                      {primaryDept ? ` · ${primaryDept}` : ''}
                    </p>
                  </div>

                  <div className="trn-entity-card__meta">
                    <div className="trn-entity-card__stats">
                      <span><strong>{c.chapters_count}</strong> chương</span>
                      <span>·</span>
                      <span><strong>{c.lessons_count}</strong> bài</span>
                    </div>
                    <Badge kind="lifecycleStatus" value={lifecycle}>
                      <span className="tabular-nums">
                        {label('lifecycleStatus', lifecycle)} ({c.version_code || 'v2026.1'})
                      </span>
                    </Badge>
                  </div>
                </article>
              );
            })}
          </div>
          <Pagination
            page={data.page}
            pageSize={data.page_size}
            total={data.total}
            itemLabel="môn học"
            alwaysShow
            plain
            onChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </>
      )}

      {data && data.items.length > 0 && viewMode === 'table' && (
        <div className="t-table-card" aria-busy={loading}>
          <div className="t-table-wrap">
            <table
              className="t-table t-course-table t-course-list-table t-sub-compact"
              style={{ tableLayout: 'fixed', width: '100%', minWidth: 1120 }}
            >
              <colgroup>
                <col style={{ width: '10%' }} />
                <col style={{ width: '19%' }} />
                <col style={{ width: '15%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '10%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="t-code-col">Mã môn</th>
                  <th>Tên môn</th>
                  <th>Đơn vị</th>
                  <th>Giảng viên</th>
                  <th>Trạng thái</th>
                  <th>Phiên bản</th>
                  <th className="t-actions-col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((c) => {
                  const instr = formatCourseInstructors(c);
                  const primaryDept = getPrimaryDepartment(c, deptNameById);
                  const lifecycle = c.lifecycle_status || (c.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT');
                  const canDelete = c.classes_count === 0 && c.can_manage !== false && c.can_delete !== false;
                  return (
                    <tr key={c.id}>
                      <td className="t-code-col" style={{ fontSize: 13 }}>{c.code}</td>
                      <td style={{ fontSize: 13 }}>
                        <div className="trn-cell-stack">
                          <Link to={`/teaching/courses/${c.id}`} className="t-course-table__link" style={{ fontSize: 13 }}>
                            <strong>{c.title}</strong>
                          </Link>
                          <div className="t-muted tabular-nums" style={{ fontSize: 11 }}>
                            {c.chapters_count} chương · {c.lessons_count} bài
                          </div>
                        </div>
                      </td>
                      <td style={{ fontSize: 13 }} title={primaryDept || undefined}>{primaryDept || '—'}</td>
                      <td style={{ fontSize: 13 }} title={instr.full}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                          <span>{instr.display}</span>
                          {instr.extraCount > 0 && (
                            <span className="t-course-multi-badge tabular-nums" style={{ fontSize: 12 }}>+{instr.extraCount}</span>
                          )}
                        </span>
                      </td>
                      <td style={{ fontSize: 12 }}><Badge kind="course" value={c.status} /></td>
                      <td style={{ fontSize: 12 }}>
                        <Badge kind="lifecycleStatus" value={lifecycle}>
                          <span className="tabular-nums">
                            {label('lifecycleStatus', lifecycle)} ({c.version_code || 'v2026.1'})
                          </span>
                        </Badge>
                      </td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <Link
                            to={`/teaching/courses/${c.id}`}
                            className="t-icon-action"
                            aria-label={`Xem chi tiết môn học ${c.title}`}
                            title="Xem chi tiết môn học"
                          >
                            <IconEye size={16} />
                          </Link>
                          <button
                            type="button"
                            className="t-icon-action"
                            disabled={c.can_manage === false}
                            onClick={() => setEditingCourse(c)}
                            aria-label={`Chỉnh sửa môn học ${c.title}`}
                            title="Chỉnh sửa môn học"
                          >
                            <IconEdit size={16} />
                          </button>
                          <button
                            type="button"
                            className="t-icon-action t-icon-action--danger"
                            disabled={!canDelete}
                            onClick={() => setDeletingCourse(c)}
                            aria-label={`Xóa môn học ${c.title}`}
                            title={
                              c.classes_count > 0
                                ? 'Không thể xóa môn học đã đưa vào sử dụng cho lớp học'
                                : (c.can_manage === false || c.can_delete === false)
                                  ? 'Bạn không có quyền xóa môn học này'
                                  : 'Xóa môn học'
                            }
                          >
                            <IconTrash size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={data.page}
            pageSize={data.page_size}
            total={data.total}
            itemLabel="môn học"
            alwaysShow
            onChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </div>
      )}

      {showCreate && me.data && (
        <CourseCreateWizardModal
          canPickInstructor={me.data.can_pick_instructor}
          onClose={closeCreate}
          onSaved={() => {
            closeCreate();
            setPage(1);
            reload();
          }}
        />
      )}

      {editingCourse && me.data && (
        <CourseFormModal
          course={editingCourse}
          canPickInstructor={me.data.can_pick_instructor}
          onClose={() => setEditingCourse(null)}
          onSaved={() => {
            setEditingCourse(null);
            reload();
          }}
        />
      )}

      {deletingCourse && (
        <ConfirmDialog
          title="Xác nhận xóa môn học"
          message={`Bạn có chắc muốn xóa môn học "${deletingCourse.code} — ${deletingCourse.title}"? Thao tác này không thể hoàn tác.`}
          confirmLabel="Xóa môn học"
          danger
          onCancel={() => setDeletingCourse(null)}
          onConfirm={handleConfirmDelete}
        />
      )}
    </div>
  );
};
