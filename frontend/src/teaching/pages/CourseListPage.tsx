import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Course, DepartmentItem, teachingApi } from '../api';
import { IconTrash } from '../components/Icons';
import { SearchableSelect, SelectOption } from '../components/SearchableSelect';
import {
  Badge, ConfirmDialog, EmptyState, ErrorState, Loading, PageHeader, Pagination, SearchInput, errMsg, fmtDate, useAsync, useDebounced, useToast,
} from '../ui';
import { CourseFormModal } from './CourseFormModal';

const IconEdit: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

type ViewMode = 'card' | 'table';

const STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'Đang sử dụng (trừ lưu trữ)' },
  { value: 'DRAFT', label: 'Bản nháp' },
  { value: 'PUBLISHED', label: 'Đã xuất bản' },
  { value: 'INACTIVE', label: 'Ngừng hoạt động' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ' },
  { value: 'ALL', label: 'Tất cả trạng thái' },
];

const SORT_OPTIONS: SelectOption[] = [
  { value: 'updated_desc', label: 'Thứ tự mới nhất' },
  { value: 'updated_asc', label: 'Thứ tự cũ nhất' },
  { value: 'title_asc', label: 'Thứ tự A → Z' },
];

function formatCourseInstructors(c: Course): { display: string; extraCount: number; full: string } {
  const authors = Array.isArray(c.author_instructors) && c.author_instructors.length > 0
    ? c.author_instructors.filter((u) => u?.full_name)
    : c.instructor_name
      ? [{ id: c.instructor_id, code: '', full_name: c.instructor_name }]
      : [];
  const authorIds = new Set(authors.map((u) => u.id).filter(Boolean));
  const classTeachers = (Array.isArray(c.teaching_instructors) ? c.teaching_instructors : []).filter(
    (u) => u?.full_name && (!u.id || !authorIds.has(u.id))
  );
  const allNames = [...authors, ...classTeachers].map((u) => u.full_name);
  if (allNames.length === 0) return { display: 'Chưa phân công', extraCount: 0, full: 'Chưa phân công' };

  const tooltipParts: string[] = [];
  if (authors.length > 0) tooltipParts.push(`Phụ trách/Biên soạn: ${authors.map((u) => u.full_name).join(', ')}`);
  if (classTeachers.length > 0) tooltipParts.push(`Đứng lớp: ${classTeachers.map((u) => u.full_name).join(', ')}`);
  const full = tooltipParts.join(' · ') || allNames.join(', ');

  if (allNames.length === 1) return { display: allNames[0], extraCount: 0, full };
  if (allNames.length === 2) return { display: `${allNames[0]}, ${allNames[1]}`, extraCount: 0, full };
  return { display: `${allNames[0]}, ${allNames[1]}`, extraCount: allNames.length - 2, full };
}

export const CourseListPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [q, setQ] = useState(params.get('q') || '');
  const dq = useDebounced(q);
  const [departmentId, setDepartmentId] = useState('');
  const [instructorId, setInstructorId] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('updated_desc');
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = window.localStorage.getItem('lmsplus:courses-view');
      return saved === 'table' ? 'table' : 'card';
    } catch {
      return 'card';
    }
  });

  const [depts, setDepts] = useState<DepartmentItem[]>([]);
  const [instructors, setInstructors] = useState<Array<{ id: string; code: string; full_name: string }>>([]);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [deletingCourse, setDeletingCourse] = useState<Course | null>(null);

  const me = useAsync(() => teachingApi.me(), []);
  const { data, error, loading, reload } = useAsync(
    () => teachingApi.courses({ q: dq, department_id: departmentId, instructor_id: instructorId, status, sort, page, page_size: 12 }),
    [dq, departmentId, instructorId, status, sort, page]
  );

  useEffect(() => {
    teachingApi.listDepartments().then((r) => setDepts(r.items || [])).catch(() => setDepts([]));
    teachingApi.users('INSTRUCTOR').then((r) => setInstructors(r.items || [])).catch(() => setInstructors([]));
  }, []);

  const changeViewMode = (next: ViewMode) => {
    setViewMode(next);
    try {
      window.localStorage.setItem('lmsplus:courses-view', next);
    } catch { /* ignore */ }
  };

  const deptOptions = useMemo<SelectOption[]>(
    () => [{ value: '', label: 'Tất cả khoa/bộ môn' }, ...depts.map((d) => ({ value: d.id, code: d.code, label: d.name }))],
    [depts]
  );

  const instructorOptions = useMemo<SelectOption[]>(() => {
    const byId = new Map<string, { value: string; code?: string; label: string }>();
    for (const u of instructors) {
      if (u?.id) byId.set(u.id, { value: u.id, code: u.code, label: u.full_name });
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

  const hasFilters = Boolean(dq || departmentId || instructorId || status);

  return (
    <div className="t-page">
      <PageHeader
        title="Quản lý môn học"
        actions={
          <div className="t-actions">
            <div className="t-view-switch" role="group" aria-label="Chế độ hiển thị danh sách môn học">
              <button
                type="button"
                className={`t-view-switch__btn${viewMode === 'card' ? ' is-active' : ''}`}
                onClick={() => changeViewMode('card')}
                aria-pressed={viewMode === 'card'}
                title="Hiển thị dạng thẻ"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
                <span>Thẻ</span>
              </button>
              <button
                type="button"
                className={`t-view-switch__btn${viewMode === 'table' ? ' is-active' : ''}`}
                onClick={() => changeViewMode('table')}
                aria-pressed={viewMode === 'table'}
                title="Hiển thị dạng bảng"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M3 10h18M9 10v10" />
                </svg>
                <span>Bảng</span>
              </button>
            </div>
            {me.data?.can_create_course && (
              <button type="button" className="t-btn t-btn--primary" onClick={() => setParams({ new: '1' })}>
                + Tạo môn học
              </button>
            )}
          </div>
        }
      />

      <div className="t-course-toolbar">
        <SearchInput
          value={q}
          onChange={(v) => { setQ(v); setPage(1); }}
          placeholder="Tìm theo tên hoặc mã môn..."
          label="Tìm kiếm theo tên hoặc mã môn"
        />
        <SearchableSelect
          value={departmentId}
          onChange={(val) => { setDepartmentId(val); setPage(1); }}
          options={deptOptions}
          placeholder="Khoa/Bộ môn"
          searchPlaceholder="Tìm khoa/bộ môn theo mã hoặc tên..."
          ariaLabel="Lọc theo khoa/bộ môn"
        />
        <SearchableSelect
          value={instructorId}
          onChange={(val) => { setInstructorId(val); setPage(1); }}
          options={instructorOptions}
          placeholder="Giảng viên"
          searchPlaceholder="Tìm giảng viên theo mã hoặc tên..."
          ariaLabel="Lọc theo giảng viên"
        />
        <SearchableSelect
          value={status}
          onChange={(val) => { setStatus(val); setPage(1); }}
          options={STATUS_FILTER_OPTIONS}
          searchable={false}
          placeholder="Trạng thái"
          ariaLabel="Lọc theo trạng thái"
        />
        <SearchableSelect
          value={sort}
          onChange={(val) => { setSort(val); setPage(1); }}
          options={SORT_OPTIONS}
          searchable={false}
          placeholder="Sắp xếp theo"
          ariaLabel="Sắp xếp danh sách môn học"
        />
      </div>

      {loading && !data && <Loading rows={4} />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && data.items.length === 0 && (
        <EmptyState
          title={hasFilters ? 'Không có môn học phù hợp bộ lọc' : 'Chưa có môn học nào'}
          text={hasFilters ? 'Thử đổi từ khóa hoặc điều chỉnh các bộ lọc phía trên.' : 'Tạo môn học đầu tiên để bắt đầu xây dựng chương trình và bài giảng.'}
          action={
            me.data?.can_create_course && !hasFilters ? (
              <button type="button" className="t-btn t-btn--primary" onClick={() => setParams({ new: '1' })}>
                + Tạo môn học
              </button>
            ) : undefined
          }
        />
      )}

      {data && data.items.length > 0 && (
        <>
          {viewMode === 'card' ? (
            <div className="t-grid-3" aria-busy={loading}>
              {data.items.map((c) => {
                const instr = formatCourseInstructors(c);
                const canDelete = c.classes_count === 0 && c.can_manage !== false && c.can_delete !== false;
                return (
                  <article key={c.id} className="t-course-card t-course-card--framed">
                    <Link to={`/teaching/courses/${c.id}`} className="t-course-card__main">
                      <div className="t-course-card__top-row">
                        <div className="t-course-card__badges">
                          <span className="t-code-pill">{c.code}</span>
                          <span className="t-version-pill tabular-nums">{c.version_code || 'v2026.1'}</span>
                        </div>
                        <Badge kind="course" value={c.status} />
                      </div>

                      <h3 className="t-course-card__title">{c.title}</h3>
                      {/* {c.description && (
                        <p className="t-sub t-course-card__desc">{c.description}</p>
                      )} */}

                      <div className="t-course-card__info">
                        <div className="t-course-card__info-row" title={instr.full}>
                          <span className="t-course-card__info-label">Giảng viên:</span>
                          <span className="t-course-card__info-val">{instr.display}</span>
                          {instr.extraCount > 0 && (
                            <span className="t-course-multi-badge tabular-nums">+{instr.extraCount}</span>
                          )}
                        </div>
                        <div className="t-course-card__info-row">
                          <span className="t-course-card__info-label">Khoa/Bộ môn:</span>
                          <span className="t-course-card__info-val">{c.department_name || 'Chưa phân đơn vị'}</span>
                        </div>
                      </div>

                      <div className="t-course-card__metrics tabular-nums">
                        <span><strong>{c.chapters_count}</strong> chương</span>
                        <span><strong>{c.lessons_count}</strong> bài</span>
                        <span><strong>{c.classes_count}</strong> lớp sử dụng</span>
                      </div>

                      
                    </Link>

                    <div className="t-course-card__footer">
                      <span className="t-sub">Cập nhật {fmtDate(c.updated_at)}</span>
                      <div className="t-course-row-actions">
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
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="t-card t-card--flush t-table-wrap" aria-busy={loading}>
              <table className="t-table t-course-table">
                <thead>
                  <tr>
                    <th>Mã môn</th>
                    <th>Tên môn</th>
                    <th>Giảng viên</th>
                    <th>Khoa / Bộ môn</th>
                    <th className="t-num-col">Chương</th>
                    <th className="t-num-col">Bài</th>
                    <th className="t-num-col">Lớp sử dụng</th>
                    <th>Trạng thái</th>
                    <th>Phiên bản</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((c) => {
                    const instr = formatCourseInstructors(c);
                    const canDelete = c.classes_count === 0 && c.can_manage !== false && c.can_delete !== false;
                    return (
                      <tr key={c.id}>
                        <td>
                          <span className="t-code-pill">{c.code}</span>
                        </td>
                        <td>
                          <Link to={`/teaching/courses/${c.id}`} className="t-course-table__link">
                            <strong>{c.title}</strong>
                          </Link>
                        </td>
                        <td title={instr.full}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span>{instr.display}</span>
                            {instr.extraCount > 0 && (
                              <span className="t-course-multi-badge tabular-nums">+{instr.extraCount}</span>
                            )}
                          </span>
                        </td>
                        <td>{c.department_name || '—'}</td>
                        <td className="t-num-col tabular-nums">{c.chapters_count}</td>
                        <td className="t-num-col tabular-nums">{c.lessons_count}</td>
                        <td className="t-num-col tabular-nums">{c.classes_count}</td>
                        <td>
                          <Badge kind="course" value={c.status} />
                        </td>
                        <td>
                          <span className="t-version-pill tabular-nums">{c.version_code || 'v2026.1'}</span>
                        </td>
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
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
          )}
          <Pagination page={data.page} pageSize={data.page_size} total={data.total} onChange={setPage} />
        </>
      )}

      {showCreate && me.data && (
        <CourseFormModal
          canPickInstructor={me.data.can_pick_instructor}
          onClose={closeCreate}
          onSaved={(c, action) => {
            if (action === 'continue') {
              navigate(`/teaching/courses/${c.id}?section=content`);
            } else {
              closeCreate();
              setPage(1);
              reload();
            }
          }}
        />
      )}

      {editingCourse && me.data && (
        <CourseFormModal
          course={editingCourse}
          canPickInstructor={me.data.can_pick_instructor}
          onClose={() => setEditingCourse(null)}
          onSaved={(c, action) => {
            setEditingCourse(null);
            if (action === 'continue') {
              navigate(`/teaching/courses/${c.id}?section=content`);
            } else {
              reload();
            }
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
