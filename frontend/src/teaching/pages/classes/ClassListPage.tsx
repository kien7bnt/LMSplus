import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ClassOrigin, ClassStatus, ClassSummary, teachingApi } from '../../api';
import { IconEdit, IconEye, IconPlus, IconTrash } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import {
  Badge, ConfirmDialog, EmptyState, ErrorState, Loading, PageHeader, Pagination, SearchInput, Tone,
  displayClassTitle, errMsg, fmtDate, fmtDateTime, fmtPct, label, useAsync, useDebounced, useToast,
} from '../../ui';
import { ClassFormModal } from './ClassFormModal';

export { ClassFormModal } from './ClassFormModal';

const ALL_STATUSES: ClassStatus[] = ['DRAFT', 'UPCOMING', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'ARCHIVED'];

const CLASS_ORIGIN_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'Mọi loại lớp môn' },
  { value: 'COHORT_LINKED', label: 'Thuộc Lớp khóa' },
  { value: 'STANDALONE', label: 'Lớp môn độc lập' },
];

const STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'Tất cả trạng thái' },
  ...ALL_STATUSES.map((s) => ({ value: s, label: label('class', s) })),
];

export const ClassListPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') || '');
  const dq = useDebounced(q);
  const status = sp.get('status') || '';
  const courseId = sp.get('course_id') || '';
  const classOriginFilter = (sp.get('class_origin') as ClassOrigin | '') || '';
  const focusAssessment = sp.get('focus') === 'assessment';
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const [creating, setCreating] = useState(sp.get('new') === '1');
  const [editing, setEditing] = useState<ClassSummary | null>(null);
  const [deleting, setDeleting] = useState<ClassSummary | null>(null);
  const [pageSize, setPageSize] = useState(12);

  const meReq = useAsync(() => teachingApi.me(), []);
  const coursesReq = useAsync(() => teachingApi.courses({ page_size: 100 }), []);
  const listReq = useAsync(
    () =>
      teachingApi.classes({
        q: dq || undefined,
        status: status || undefined,
        course_id: courseId || undefined,
        class_origin: classOriginFilter || undefined,
        page,
        page_size: pageSize,
      }),
    [dq, status, courseId, classOriginFilter, page, pageSize]
  );

  const updateParam = (key: string, val: string) => {
    const next = new URLSearchParams(sp);
    if (val) next.set(key, val);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setSp(next, { replace: true });
  };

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

  const hasFilters = Boolean(q || status || courseId || classOriginFilter);

  return (
    <div className="t-page">
      <PageHeader
        title={focusAssessment ? 'Kiểm tra, Bài tập & Bảng điểm' : 'Quản lý lớp môn học'}
        actions={
          !focusAssessment && meReq.data?.can_create_class ? (
            <button type="button" className="t-btn t-btn--primary" onClick={() => setCreating(true)}>
              <IconPlus size={16} /> Tạo lớp môn học
            </button>
          ) : undefined
        }
      />

      <div className="t-cohort-toolbar">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            updateParam('q', v);
          }}
          placeholder="Tìm theo mã lớp, tên lớp, môn học…"
          label="Tìm kiếm theo mã lớp, tên lớp hoặc môn học"
        />
        <SearchableSelect
          value={courseId}
          onChange={(val) => updateParam('course_id', val)}
          options={courseFilterOptions}
          placeholder="Môn học"
          searchPlaceholder="Tìm môn học theo mã hoặc tên..."
          ariaLabel="Lọc theo môn học"
        />
        <SearchableSelect
          value={classOriginFilter}
          onChange={(val) => updateParam('class_origin', val)}
          options={CLASS_ORIGIN_FILTER_OPTIONS}
          searchable={false}
          placeholder="Loại lớp môn"
          ariaLabel="Lọc theo nguồn lớp môn"
        />
        <SearchableSelect
          value={status}
          onChange={(val) => updateParam('status', val)}
          options={STATUS_FILTER_OPTIONS}
          searchable={false}
          placeholder="Trạng thái"
          ariaLabel="Lọc theo trạng thái lớp"
        />
      </div>

      {listReq.loading && !listReq.data && <Loading rows={4} />}
      {listReq.error && <ErrorState error={listReq.error} onRetry={listReq.reload} />}
      {!listReq.loading && !listReq.error && listReq.data && (
        <>
          {listReq.data.items.length === 0 ? (
            <EmptyState
              title={hasFilters ? 'Không có lớp môn học phù hợp bộ lọc' : 'Chưa có lớp môn học nào'}
              text={hasFilters ? 'Thử đổi từ khóa hoặc điều chỉnh các bộ lọc phía trên.' : 'Tạo lớp môn học đầu tiên để bắt đầu quản lý buổi học và điểm danh.'}
              action={
                !focusAssessment && meReq.data?.can_create_class && !hasFilters ? (
                  <button type="button" className="t-btn t-btn--primary" onClick={() => setCreating(true)}>
                    <IconPlus size={16} /> Tạo lớp môn học
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="t-card t-card--flush t-table-wrap" aria-busy={listReq.loading}>
                <table className="t-table t-course-table t-sub-compact">
                  <thead>
                    <tr>
                      <th>Tên lớp môn học</th>
                      <th>Môn học liên kết</th>
                      <th>Giảng viên giảng dạy</th>
                      <th>Phân loại</th>
                      <th className="t-num-col">Học viên</th>
                      <th className="t-num-col">Buổi đã học</th>
                      <th className='center'>Trạng thái</th>
                      <th className="t-actions-col t-padding-actions">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listReq.data.items.map((cls) => {
                      const primary = cls.staff.find((s) => s.staff_role === 'PRIMARY_INSTRUCTOR');
                      const fullTitle = displayClassTitle(cls);
                      const canManage = cls.capabilities ? cls.capabilities.can_manage_class : Boolean(meReq.data?.can_create_class);
                      const isUnused = cls.status === 'DRAFT' || (cls.student_count === 0 && cls.sessions_total === 0);
                      const canDelete = canManage && isUnused;
                      const dateRange = [cls.start_date ? fmtDate(cls.start_date) : '', cls.end_date ? fmtDate(cls.end_date) : '']
                        .filter(Boolean)
                        .join(' – ');
                      return (
                        <tr key={cls.id}>
                          <td style={{maxWidth: 350}}>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flexDirection: 'column'  }}>
                              <span className="t-code-plain tabular-nums">{cls.code}</span>
                              <Link to={`/teaching/classes/${cls.id}`} className="t-course-table__link">
                                {fullTitle}
                              </Link>
                            </div>
                            {dateRange && <div className="t-sub t-nowrap tabular-nums">{dateRange}</div>}
                          </td>
                          <td style={{maxWidth: 220}}>
                            {cls.course ? (
                              <div style={{ display: 'flex',gap: 6, flexWrap: 'wrap', flexDirection: 'column' }}>
                                <span className="t-code-plain tabular-nums">{cls.course.code}</span>
                                <Link className="t-course-table__link" to={`/teaching/courses/${cls.course.id}`}>
                                  {cls.course.title}
                                </Link>
                              </div>
                            ) : (
                              <span className="t-muted t-small">Chưa gắn môn học</span>
                            )}
                          </td>
                          <td>{primary?.full_name || '—'}</td>
                          <td className="t-nowrap">{label('classOrigin', cls.class_origin || (cls.cohort_id ? 'COHORT_LINKED' : 'STANDALONE'))}</td>
                          <td className="t-num-col tabular-nums">
                            {cls.student_count}
                            {cls.max_students ? `/${cls.max_students}` : ''}
                          </td>
                          <td className="t-num-col tabular-nums">{cls.sessions_done}/{cls.sessions_total}  </td>
                          <td className='center'><Badge kind="class" value={cls.status} /></td>
                          <td className="t-actions-col">
                            <div className="t-course-row-actions">
                              {focusAssessment ? (
                                <>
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
                                    className="t-icon-action"
                                    to={`/teaching/classes/${cls.id}`}
                                    aria-label={`Xem chi tiết lớp ${cls.code}`}
                                    title="Mở chi tiết lớp"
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
            </>
          )}
        </>
      )}

      {(creating || editing) && (
        <ClassFormModal
          initial={editing || undefined}
          defaultCourseId={courseId || undefined}
          canPickInstructor={Boolean(meReq.data?.can_pick_instructor)}
          onClose={() => {
            setCreating(false);
            setEditing(null);
            if (sp.get('new')) updateParam('new', '');
          }}
          onSaved={(saved) => {
            const wasCreating = creating;
            setCreating(false);
            setEditing(null);
            if (wasCreating) navigate(`/teaching/classes/${saved.id}`);
            else listReq.reload();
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
