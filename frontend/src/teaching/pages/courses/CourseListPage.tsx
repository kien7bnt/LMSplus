import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Course, DepartmentItem, teachingApi } from '../../api';
import { IconEdit, IconEye, IconPlus, IconTrash } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import {
  Badge, Btn, ConfirmDialog, EmptyState, ErrorState, Loading, PageHeader, Pagination, SearchInput, errMsg, useAsync, useDebounced, useToast,
} from '../../ui';
import { CourseFormModal } from './CourseFormModal';

const STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'Đang sử dụng (trừ lưu trữ)' },
  { value: 'DRAFT', label: 'Bản nháp' },
  { value: 'PUBLISHED', label: 'Đã xuất bản' },
  { value: 'INACTIVE', label: 'Ngừng hoạt động' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ' },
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
  const navigate = useNavigate();
  const toast = useToast();

  const [q, setQ] = useState(params.get('q') || '');
  const dq = useDebounced(q);
  const [departmentId, setDepartmentId] = useState('');
  const [instructorId, setInstructorId] = useState('');
  const [status, setStatus] = useState('');
  const [versionFilter, setVersionFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  const [depts, setDepts] = useState<DepartmentItem[]>([]);
  const [instructors, setInstructors] = useState<Array<{ id: string; code: string; full_name: string }>>([]);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [deletingCourse, setDeletingCourse] = useState<Course | null>(null);

  const me = useAsync(() => teachingApi.me(), []);
  const { data, error, loading, reload } = useAsync(
    () =>
      teachingApi.courses({
        q: dq,
        department_id: departmentId,
        instructor_id: instructorId,
        status,
        lifecycle_status: versionFilter || undefined,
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
        label: d.code ? `${d.code} - ${d.name}` : d.name,
        searchText: `${d.code || ''} ${d.name}`,
      })),
    ],
    [depts]
  );

  const instructorOptions = useMemo<SelectOption[]>(() => {
    const byId = new Map<string, SelectOption>();
    for (const u of instructors) {
      if (u?.id) {
        byId.set(u.id, {
          value: u.id,
          label: u.code ? `${u.code} - ${u.full_name}` : u.full_name,
          searchText: `${u.code || ''} ${u.full_name}`,
        });
      }
    }
    for (const c of data?.items || []) {
      for (const u of [...(c.author_instructors || []), ...(c.teaching_instructors || [])]) {
        if (u?.id && !byId.has(u.id)) {
          byId.set(u.id, {
            value: u.id,
            label: u.code ? `${u.code} - ${u.full_name}` : u.full_name,
            searchText: `${u.code || ''} ${u.full_name}`,
          });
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

  const hasFilters = Boolean(dq || departmentId || instructorId || status || versionFilter);

  return (
    <div className="t-page">
      <PageHeader
        title="Quản lý môn học"
        actions={
          me.data?.can_create_course ? (
            <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setParams({ new: '1' })}>
              Tạo môn học
            </Btn>
          ) : undefined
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
          placeholder="Đơn vị"
          searchPlaceholder="Tìm đơn vị theo mã hoặc tên..."
          ariaLabel="Lọc theo đơn vị"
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
          value={versionFilter}
          onChange={(val) => { setVersionFilter(val); setPage(1); }}
          options={VERSION_FILTER_OPTIONS}
          searchable={false}
          placeholder="Phiên bản"
          ariaLabel="Lọc theo phiên bản"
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
              <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setParams({ new: '1' })}>
                Tạo môn học
              </Btn>
            ) : undefined
          }
        />
      )}

      {data && data.items.length > 0 && (
        <div className="t-card t-card--flush" aria-busy={loading}>
          <div className="t-table-wrap">
            <table className="t-table t-course-table t-sub-compact">
              <thead>
                <tr>
                  <th>Mã môn</th>
                  <th>Tên môn</th>
                  <th>Giảng viên</th>
                  <th>Đơn vị</th>
                  <th>Số lớp</th>
                  <th>Trạng thái</th>
                  <th>Phiên bản</th>
                  <th>Thao tác</th>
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
                      <td>
                        <span className="tabular-nums">{c.code}</span>
                      </td>
                      <td style={{ minWidth: 160, maxWidth: 240 }}>
                        <Link to={`/teaching/courses/${c.id}`} className="t-course-table__link">
                          <span>{c.title}</span>
                        </Link>
                      </td>
                      <td title={instr.full} style={{ minWidth: 150 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                          {instr.display.includes(', ') ? (
                            instr.display.split(', ').map((name, idx, arr) => (
                              <span key={`${name}-${idx}`} className="t-nowrap">
                                {name}{idx < arr.length - 1 ? ', ' : ''}
                              </span>
                            ))
                          ) : (
                            <span className="t-nowrap">{instr.display}</span>
                          )}
                          {instr.extraCount > 0 && (
                            <span className="t-course-multi-badge tabular-nums">+{instr.extraCount}</span>
                          )}
                        </span>
                      </td>
                      <td title={primaryDept || 'Chưa phân đơn vị'}>
                        {primaryDept || '—'}
                      </td>
                      <td className="tabular-nums">{c.classes_count}</td>
                      <td>
                        <Badge kind="course" value={c.status} />
                      </td>
                      <td>
                        <div className="t-inline-pills">
                          <span className="t-version-pill tabular-nums">{c.version_code || 'v2026.1'}</span>
                          <Badge kind="lifecycleStatus" value={lifecycle} />
                        </div>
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
