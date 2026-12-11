/**
 * Cấp 2 — Danh sách Khóa học (Program Cohorts).
 */
import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CohortSummary, masterApi } from '../../api';
import {
  Badge,
  Btn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Pagination,
  SearchInput,
  errMsg,
  fmtDate,
  useAsync,
  useDebounced,
  useToast,
} from '../../ui';
import { IconEdit, IconEye, IconPlus, IconTrash } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import { COHORT_SORT_OPTIONS, COHORT_STATUS_OPTIONS } from './cohortHelpers';
import { CreateCohortModal, EditCohortModal } from './CohortModals';

export const CohortListPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [curriculumId, setCurriculumId] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('updated_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [creating, setCreating] = useState(false);
  const [editTarget, setEditTarget] = useState<CohortSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CohortSummary | null>(null);

  const curriculaReq = useAsync(() => masterApi.listCurricula({ status: 'ALL', page_size: 100 }), []);
  const list = useAsync(
    () => masterApi.listCohorts({ q: dq, curriculum_id: curriculumId || undefined, status, sort, page, page_size: pageSize }),
    [dq, curriculumId, status, sort, page, pageSize]
  );

  const curriculumOptions = useMemo<SelectOption[]>(() => {
    const items = curriculaReq.data?.items || [];
    return [
      { value: '', label: 'Tất cả khung chương trình' },
      ...items.map((curr) => ({
        value: curr.id,
        code: curr.code,
        label: curr.title,
      })),
    ];
  }, [curriculaReq.data?.items]);

  const sortedItems = useMemo(() => {
    const items = [...(list.data?.items || [])];
    if (sort === 'updated_asc') {
      items.sort((a, b) => String(a.updated_at || '').localeCompare(String(b.updated_at || '')));
    } else if (sort === 'title_asc') {
      items.sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }));
    } else {
      items.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
    }
    return items;
  }, [list.data?.items, sort]);

  return (
    <div className="t-page">
      <PageHeader
        title="Khóa học"
        subtitle={list.data ? `Tổng ${list.data.total.toLocaleString('vi-VN')} khóa học` : undefined}
        actions={
          <div className="t-actions">
            <Btn variant="primary" onClick={() => setCreating(true)} icon={<IconPlus size={16} />}>Tạo khóa học</Btn>
          </div>
        }
      />

      <div className="t-cohort-toolbar">
        <SearchInput
          value={q}
          onChange={(v) => { setQ(v); setPage(1); }}
          placeholder="Tìm theo mã, tên khóa học, niên khóa, học kỳ..."
          label="Tìm kiếm khóa học"
        />
        <SearchableSelect
          value={curriculumId}
          onChange={(val) => { setCurriculumId(val); setPage(1); }}
          options={curriculumOptions}
          placeholder="Khung chương trình"
          searchPlaceholder="Tìm khung chương trình..."
          ariaLabel="Lọc theo khung chương trình"
        />
        <SearchableSelect
          value={status}
          onChange={(val) => { setStatus(val); setPage(1); }}
          options={COHORT_STATUS_OPTIONS}
          searchable={false}
          placeholder="Trạng thái"
          ariaLabel="Lọc trạng thái khóa học"
        />
        <SearchableSelect
          value={sort}
          onChange={(val) => { setSort(val); setPage(1); }}
          options={COHORT_SORT_OPTIONS}
          searchable={false}
          placeholder="Sắp xếp theo"
          ariaLabel="Sắp xếp danh sách khóa học"
        />
      </div>

      {list.loading && !list.data && <Loading rows={4} />}
      {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
      {list.data && sortedItems.length === 0 && (
        <EmptyState
          title={dq || status || curriculumId ? 'Không có khóa học phù hợp bộ lọc' : 'Chưa có khóa học nào'}
          text={
            dq || status || curriculumId
              ? 'Thử đổi từ khóa, khung chương trình hoặc trạng thái khác.'
              : 'Hãy tạo khóa học gắn với một Khung chương trình đã ban hành để bắt đầu ghi danh và mở lớp môn học.'
          }
          action={
            !(dq || status || curriculumId) ? (
              <Btn variant="primary" onClick={() => setCreating(true)} icon={<IconPlus size={16} />}>Tạo khóa học</Btn>
            ) : undefined
          }
        />
      )}
      {list.data && sortedItems.length > 0 && (
        <>
          <div className="t-card t-card--flush" aria-busy={list.loading}>
            <div className="t-table-wrap t-class-list-wrap">
              <table className="t-table t-course-table t-sub-compact t-cohort-list-table">
                <thead>
                  <tr>
                    <th>Mã khóa học</th>
                    <th>Tên khóa học</th>
                    <th>Khung chương trình</th>
                    <th>Niên khóa</th>
                    <th>Giai đoạn</th>
                    <th>Ngày bắt đầu - Ngày kết thúc</th>
                    <th className="t-num-col">Sĩ số học viên</th>
                    <th className="t-num-col">Số lớp học</th>
                    <th className='center'>Trạng thái</th>
                    <th className="t-actions-col t-padding-actions">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedItems.map((ch: CohortSummary) => {
                    const canDelete = ch.can_delete ?? (ch.active_students_count === 0 && ch.subject_classes_count === 0);
                    const dateRange = [ch.start_date ? fmtDate(ch.start_date) : '', ch.end_date ? fmtDate(ch.end_date) : '']
                      .filter(Boolean)
                      .join(' - ');
                    const verLabel = ch.curriculum_version_label || ch.curriculum?.version || '';
                    return (
                      <tr key={ch.id}>
                        <td><span className="t-code-plain tabular-nums">{ch.code}</span></td>
                        <td>
                          <Link to={`/teaching/cohorts/${ch.id}`} className="t-course-table__link">
                            {ch.title}
                          </Link>
                        </td>
                        <td>
                          {ch.curriculum ? (
                            <Link to={`/teaching/curricula/${ch.curriculum.id}`} className="t-course-table__link">
                              {ch.curriculum.code} - {ch.curriculum.title}{verLabel ? ` - ${verLabel}` : ''}
                            </Link>
                          ) : '—'}
                        </td>
                        <td className="tabular-nums t-nowrap">{ch.academic_year || '—'}</td>
                        <td className="t-nowrap">{ch.semester || '—'}</td>
                        <td className="tabular-nums t-nowrap">{dateRange || '—'}</td>
                        <td className="t-num-col tabular-nums t-nowrap">
                          {ch.active_students_count}/{ch.max_students ?? '—'}
                        </td>
                        <td className="t-num-col tabular-nums t-nowrap">{ch.subject_classes_count}</td>
                        <td className='center'><Badge kind="cohort" value={ch.status} /></td>
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => nav(`/teaching/cohorts/${ch.id}`)}
                              aria-label={`Xem chi tiết ${ch.title}`}
                              title="Xem chi tiết khóa học"
                            >
                              <IconEye size={16} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => setEditTarget(ch)}
                              aria-label={`Chỉnh sửa khóa học ${ch.title}`}
                              title="Chỉnh sửa khóa học & trạng thái"
                            >
                              <IconEdit size={16} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              disabled={!canDelete}
                              onClick={() => setDeleteTarget(ch)}
                              aria-label={`Xóa khóa học ${ch.title}`}
                              title={
                                canDelete
                                  ? 'Xóa khóa học chưa sử dụng'
                                  : 'Không thể xóa khóa học đã có học viên hoặc lớp môn học'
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
              page={page}
              pageSize={list.data.page_size}
              total={list.data.total}
              itemLabel="khóa học"
              alwaysShow
              onChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
            />
          </div>
        </>
      )}

      {creating && (
        <CreateCohortModal
          onClose={() => setCreating(false)}
          onCreated={(c) => {
            setCreating(false);
            push('Đã tạo khóa học (Bản nháp)', c.title, 'success');
            nav(`/teaching/cohorts/${c.id}`);
          }}
        />
      )}

      {editTarget && (
        <EditCohortModal
          cohort={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={() => {
            setEditTarget(null);
            list.reload();
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Xóa khóa học "${deleteTarget.title}"?`}
          message="Khóa học chưa có học viên và chưa có lớp môn học liên kết sẽ bị xóa vĩnh viễn."
          confirmLabel="Xóa khóa học"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteCohort(deleteTarget.id);
              setDeleteTarget(null);
              push('Đã xóa khóa học', '', 'info');
              list.reload();
            } catch (ex) {
              push('Không xóa được khóa học', errMsg(ex), 'error');
            }
          }}
        />
      )}
    </div>
  );
};
