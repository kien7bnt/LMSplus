/**
 * Cấp 1 — Quản lý Khung chương trình (Curricula) & Môn học trực thuộc.
 */
import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CurriculumItem,
  masterApi,
} from '../../api';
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
  fmtMoney,
  useAsync,
  useDebounced,
  useToast,
} from '../../ui';
import { CurriculumFormModal } from './CurriculumFormModal';
import { IconEdit, IconEye, IconPlus, IconTrash } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';

export { CurriculumDetailPage } from './CurriculumDetailPage';

const CURRICULUM_STATUS_OPTIONS: SelectOption[] = [
  { value: '', label: 'Đang sử dụng (trừ ngừng áp dụng)' },
  { value: 'DRAFT', label: 'Bản nháp' },
  { value: 'PENDING_APPROVAL', label: 'Chờ phê duyệt' },
  { value: 'PUBLISHED', label: 'Đã ban hành' },
  { value: 'DEPRECATED', label: 'Ngừng áp dụng' },
  { value: 'ALL', label: 'Tất cả trạng thái' },
];

const CURRICULUM_SORT_OPTIONS: SelectOption[] = [
  { value: 'updated_desc', label: 'Thứ tự mới nhất' },
  { value: 'updated_asc', label: 'Thứ tự cũ nhất' },
  { value: 'title_asc', label: 'Thứ tự A → Z' },
];

export const CurriculumListPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('updated_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [creating, setCreating] = useState(false);
  const [editingTarget, setEditingTarget] = useState<CurriculumItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CurriculumItem | null>(null);

  const list = useAsync(
    () => masterApi.listCurricula({ q: dq, status, sort, page, page_size: pageSize }),
    [dq, status, sort, page, pageSize]
  );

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
        title="Khung chương trình đào tạo"
        subtitle="Quản lý danh mục môn học, định mức tiết học và các khóa đào tạo sử dụng khung chương trình."
        actions={
          <Btn variant="primary" onClick={() => setCreating(true)} icon={<IconPlus size={16} />}>
            Tạo khung chương trình
          </Btn>
        }
      />

      <div className="t-curriculum-toolbar">
        <SearchInput
          value={q}
          onChange={(v) => { setQ(v); setPage(1); }}
          placeholder="Tìm theo mã hoặc tên khung chương trình..."
          label="Tìm kiếm khung chương trình"
        />
        <SearchableSelect
          value={status}
          onChange={(val) => { setStatus(val); setPage(1); }}
          options={CURRICULUM_STATUS_OPTIONS}
          searchable={false}
          placeholder="Trạng thái"
          ariaLabel="Lọc trạng thái khung chương trình"
        />
        <SearchableSelect
          value={sort}
          onChange={(val) => { setSort(val); setPage(1); }}
          options={CURRICULUM_SORT_OPTIONS}
          searchable={false}
          placeholder="Sắp xếp theo"
          ariaLabel="Sắp xếp danh sách khung chương trình"
        />
      </div>

      {list.loading && !list.data && <Loading rows={4} />}
      {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
      {list.data && sortedItems.length === 0 && (
        <EmptyState
          title={dq || status ? 'Không có khung chương trình phù hợp bộ lọc' : 'Chưa có khung chương trình nào'}
          text={dq || status ? 'Thử đổi từ khóa hoặc chọn trạng thái khác.' : 'Hãy tạo khung chương trình đầu tiên để gắn các môn học và triển khai lớp khóa học.'}
          action={
            !(dq || status) ? (
              <Btn variant="primary" onClick={() => setCreating(true)} icon={<IconPlus size={16} />}>
                Tạo khung chương trình
              </Btn>
            ) : undefined
          }
        />
      )}
      {list.data && sortedItems.length > 0 && (
        <>
          <div className="t-card t-card--flush t-table-wrap" aria-busy={list.loading}>
            <table className="t-table t-course-table">
              <thead>
                <tr>
                  <th>Mã khung</th>
                  <th>Tên khung chương trình</th>
                  <th>Phiên bản</th>
                  <th className="t-num-col">Số môn học</th>
                  <th className="t-num-col">Số khóa học</th>
                  <th className="t-num-col">Học phí &amp; dịch vụ</th>
                  <th className="t-actions-col t-padding-actions">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {sortedItems.map((c: CurriculumItem) => {
                  const effLifecycle = c.lifecycle_status || (c.status === 'ACTIVE' ? 'PUBLISHED' : c.status === 'ARCHIVED' ? 'DEPRECATED' : 'DRAFT');
                  const canManage = list.data?.capabilities?.can_manage ?? true;
                  const isDraft = c.is_editable ?? effLifecycle === 'DRAFT';
                  const canEdit = canManage && isDraft;
                  const canDelete = canManage && isDraft && c.cohorts_count === 0;
                  const tuition = typeof c.final_tuition_fee === 'number' ? c.final_tuition_fee : 0;
                  const feeCount = Number(c.service_fees_count || 0);
                  const feeTotal = Number(c.service_fees_total || 0);
                  return (
                    <tr key={c.id}>
                      <td><span className="t-code-plain tabular-nums">{c.code}</span></td>
                      <td><Link to={`/teaching/curricula/${c.id}`} className="t-course-table__link">{c.title}</Link></td>
                      <td>
                        <div className="t-inline-pills">
                          <span className="t-version-pill tabular-nums">
                            {c.version ? (/^v/i.test(c.version) ? c.version : `v${c.version}`) : '—'}
                          </span>
                          <Badge kind="curriculumLifecycleStatus" value={effLifecycle} />
                        </div>
                      </td>
                      <td className="t-num-col tabular-nums">{c.subjects_count}</td>
                      <td className="t-num-col tabular-nums">{c.cohorts_count}</td>
                      <td className="t-num-col tabular-nums">
                        {tuition > 0 ? (
                          <span>{fmtMoney(tuition)}</span>
                        ) : (
                          <span className="t-muted">—</span>
                        )}
                        {feeCount > 0 && (
                          <div className="t-muted t-small tabular-nums">
                            {feeCount} dịch vụ{feeTotal > 0 ? ` · ${fmtMoney(feeTotal)}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <button
                            type="button"
                            className="t-icon-action"
                            onClick={() => nav(`/teaching/curricula/${c.id}`)}
                            aria-label={`Xem chi tiết ${c.title}`}
                            title="Xem chi tiết khung chương trình"
                          >
                            <IconEye size={16} />
                          </button>
                          <button
                            type="button"
                            className="t-icon-action"
                            disabled={!canEdit}
                            onClick={() => setEditingTarget(c)}
                            aria-label={`Chỉnh sửa khung chương trình ${c.title}`}
                            title={
                              canEdit
                                ? 'Chỉnh sửa khung chương trình'
                                : !canManage
                                  ? 'Bạn không có quyền chỉnh sửa khung chương trình'
                                  : 'Chỉ có thể chỉnh sửa khung chương trình ở trạng thái Bản nháp'
                            }
                          >
                            <IconEdit size={16} />
                          </button>
                          <button
                            type="button"
                            className="t-icon-action t-icon-action--danger"
                            disabled={!canDelete}
                            onClick={() => setDeleteTarget(c)}
                            aria-label={`Xóa khung chương trình ${c.title}`}
                            title={
                              canDelete
                                ? 'Xóa khung chương trình'
                                : !isDraft
                                  ? 'Chỉ có thể xóa khung chương trình ở trạng thái Bản nháp'
                                  : 'Không thể xóa khung đang được khóa học sử dụng'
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
            <Pagination
              page={page}
              pageSize={list.data.page_size}
              total={list.data.total}
              itemLabel="khung chương trình"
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
        <CurriculumFormModal
          onClose={() => setCreating(false)}
          onSaved={(created) => {
            setCreating(false);
            push('Đã tạo khung chương trình mới', created.title, 'success');
            nav(`/teaching/curricula/${created.id}`);
          }}
        />
      )}

      {editingTarget && (
        <CurriculumFormModal
          curr={editingTarget}
          onClose={() => setEditingTarget(null)}
          onSaved={() => {
            setEditingTarget(null);
            push('Đã cập nhật khung chương trình', '', 'success');
            list.reload();
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Xóa khung chương trình "${deleteTarget.title}"?`}
          message="Khung chương trình chưa gắn khóa học nào sẽ bị xóa vĩnh viễn."
          confirmLabel="Xóa khung CT"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteCurriculum(deleteTarget.id);
              setDeleteTarget(null);
              push('Đã xóa khung chương trình', '', 'info');
              list.reload();
            } catch (ex) {
              push('Không xóa được khung chương trình', errMsg(ex), 'error');
            }
          }}
        />
      )}
    </div>
  );
};
