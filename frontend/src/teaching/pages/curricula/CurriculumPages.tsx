/**
 * Cấp 1 — Quản lý Khung chương trình (Curricula) & Môn học trực thuộc.
 */
import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CurriculumItem,
  masterApi,
} from '../../api';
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
  fmtMoney,
  fmtMoneyNumber,
  label,
  useAsync,
  useDebounced,
  useToast,
} from '../../ui';
import { CurriculumCreateWizardModal } from './CurriculumCreateWizardModal';
import { CurriculumFormModal } from './CurriculumFormModal';
import { IconEdit, IconEye, IconPlus, IconTrash } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';

export { CurriculumDetailPage } from './CurriculumDetailPage';

const CURRICULUM_STATUS_SEGMENTS: SelectOption[] = [
  { value: '', label: 'Đang dùng' },
  { value: 'DRAFT', label: 'Bản nháp' },
  { value: 'PENDING_APPROVAL', label: 'Chờ duyệt' },
  { value: 'PUBLISHED', label: 'Đã ban hành' },
  { value: 'ALL', label: 'Tất cả trạng thái' },
];

const CURRICULUM_SORT_OPTIONS: SelectOption[] = [
  { value: 'updated_desc', label: 'Mới cập nhật' },
  { value: 'updated_asc', label: 'Cũ nhất' },
  { value: 'title_asc', label: 'Tên A → Z' },
];

export const CurriculumListPage: React.FC = () => {
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });

  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('updated_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('table');
  const [editingTarget, setEditingTarget] = useState<CurriculumItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CurriculumItem | null>(null);

  const creating = sp.get('new') === '1';
  const openCreate = () => {
    const next = new URLSearchParams(sp);
    next.set('new', '1');
    setSp(next, { replace: true });
  };
  const closeCreate = () => {
    const next = new URLSearchParams(sp);
    next.delete('new');
    setSp(next, { replace: true });
  };

  const changeViewMode = (next: 'grid' | 'table') => {
    setViewMode(next);
  };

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

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (dq.trim()) {
      chips.push({ key: 'q', label: 'Từ khóa', valueLabel: dq.trim(), onRemove: () => { setQ(''); setPage(1); } });
    }
    if (status) {
      const lbl = CURRICULUM_STATUS_SEGMENTS.find((s) => s.value === status)?.label || status;
      chips.push({ key: 'status', label: 'Trạng thái', valueLabel: lbl, onRemove: () => { setStatus(''); setPage(1); } });
    }
    return chips;
  }, [dq, status]);

  return (
    <div className="t-page">
      <PageHeader
        title="Khung chương trình đào tạo"
        subtitle={list.data ? `Tổng ${list.data.total.toLocaleString('vi-VN')} khung chương trình` : undefined}
        actions={
          <Btn variant="primary" onClick={openCreate} icon={<IconPlus size={16} />}>
            Tạo khung chương trình
          </Btn>
        }
      />

      <div className="trn-filter-row">
        <div className="trn-filter-row__search">
          <SearchInput
            value={q}
            onChange={(v) => { setQ(v); setPage(1); }}
            placeholder="Tìm mã hoặc tên khung..."
            label="Tìm kiếm khung chương trình"
          />
        </div>
        <div className="trn-filter-row__select">
          <SearchableSelect
            value={status}
            onChange={(val) => {
              setStatus(val);
              setPage(1);
            }}
            options={CURRICULUM_STATUS_SEGMENTS}
            searchable={false}
            placeholder="Trạng thái"
            ariaLabel="Lọc theo trạng thái khung chương trình"
          />
        </div>
        <div className="trn-filter-row__select">
          <SearchableSelect
            value={sort}
            onChange={(val) => { setSort(val); setPage(1); }}
            options={CURRICULUM_SORT_OPTIONS}
            searchable={false}
            placeholder="Sắp xếp"
            ariaLabel="Sắp xếp danh sách khung chương trình"
          />
        </div>
        <div className="trn-filter-row__end">
          <FilterChipBar
            inline
            chips={activeChips}
            onResetAll={() => {
              setQ('');
              setStatus('');
              setPage(1);
            }}
          />
          <ViewModeToggle mode={viewMode} onChange={changeViewMode} />
        </div>
      </div>

      {list.loading && !list.data && <Loading rows={4} />}
      {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
      {list.data && sortedItems.length === 0 && (
        <EmptyState
          title={dq || status ? 'Không có khung chương trình phù hợp bộ lọc' : 'Chưa có khung chương trình nào'}
          text={
            dq || status
              ? 'Thử xóa bộ lọc hoặc tìm bằng từ khóa khác.'
              : 'Khởi tạo Khung chương trình đầu tiên để thiết kế lộ trình môn học theo giai đoạn và mở khóa đào tạo.'
          }
          action={
            dq || status ? (
              <Btn
                variant="secondary"
                onClick={() => {
                  setQ('');
                  setStatus('');
                  setPage(1);
                }}
              >
                Đặt lại bộ lọc
              </Btn>
            ) : (
              <Btn variant="primary" onClick={openCreate} icon={<IconPlus size={16} />}>
                Tạo khung chương trình
              </Btn>
            )
          }
        />
      )}

      {list.data && sortedItems.length > 0 && viewMode === 'grid' && (
        <>
          <div className="trn-card-grid" aria-busy={list.loading}>
            {sortedItems.map((c: CurriculumItem) => {
              const effLifecycle = c.lifecycle_status || (c.status === 'ACTIVE' ? 'PUBLISHED' : c.status === 'ARCHIVED' ? 'DEPRECATED' : 'DRAFT');
              const canManage = list.data?.capabilities?.can_manage ?? true;
              const isDraft = c.is_editable ?? effLifecycle === 'DRAFT';
              const canEdit = canManage && isDraft;
              const canDelete = canManage && isDraft && c.cohorts_count === 0;
              const tuition = typeof c.final_tuition_fee === 'number' ? c.final_tuition_fee : 0;

              return (
                <article key={c.id} className="trn-entity-card trn-entity-card--compact edu-card-hover">
                  <div>
                    <div className="trn-entity-card__top">
                      <div className="trn-entity-card__head-left">
                        <CodeChip>{c.code}</CodeChip>
                      </div>
                      <div className="trn-card-front-action trn-entity-card__actions">
                        <Badge kind="curriculumLifecycleStatus" value={effLifecycle}>
                          <span className="tabular-nums">
                            {label('curriculumLifecycleStatus', effLifecycle)}
                            {c.version ? ` (${/^v/i.test(c.version) ? c.version : `v${c.version}`})` : ''}
                          </span>
                        </Badge>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              className="t-icon-action"
                              disabled={!canEdit}
                              onClick={() => setEditingTarget(c)}
                              aria-label={`Chỉnh sửa khung chương trình ${c.title}`}
                              title={canEdit ? 'Chỉnh sửa khung chương trình' : 'Chỉ sửa được ở Bản nháp'}
                            >
                              <IconEdit size={15} />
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
                                    ? 'Chỉ xóa được ở trạng thái Bản nháp'
                                    : 'Không thể xóa khung đang được khóa học sử dụng'
                              }
                            >
                              <IconTrash size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <h3 className="trn-entity-card__title">
                      <Link to={`/teaching/curricula/${c.id}`} className="trn-stretched-link">
                        {c.title}
                      </Link>
                    </h3>
                    <p className="trn-entity-card__desc">
                      {c.description || 'Chưa có mô tả chi tiết cho khung chương trình này.'}
                    </p>
                  </div>

                  <div className="trn-entity-card__meta">
                    <div className="trn-entity-card__stats">
                      <span><strong>{c.subjects_count}</strong> môn học</span>
                      <span>·</span>
                      <span><strong>{c.cohorts_count}</strong> khóa học</span>
                    </div>
                    <strong className="tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {tuition > 0 ? fmtMoney(tuition) : 'Chưa định mức'}
                    </strong>
                  </div>
                </article>
              );
            })}
          </div>
          <Pagination
            page={page}
            pageSize={list.data.page_size}
            total={list.data.total}
            plain
            itemLabel="khung chương trình"
            alwaysShow
            onChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </>
      )}

      {list.data && sortedItems.length > 0 && viewMode === 'table' && (
        <div className="t-table-card t-table-wrap" aria-busy={list.loading}>
          <table
            className="t-table t-course-table"
            style={{ tableLayout: 'fixed', width: '100%', minWidth: 1040 }}
          >
            <colgroup>
              <col style={{ width: '13%' }} />
              <col style={{ width: '32%' }} />
              <col style={{ width: '17%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '12%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className="t-code-col">Mã khung</th>
                <th>Tên khung chương trình</th>
                <th>Trạng thái &amp; Phiên bản</th>
                <th className="t-num-col">Số môn</th>
                <th className="t-num-col">Khóa học</th>
                <th className="t-num-col">Học phí</th>
                <th className="t-actions-col">Thao tác</th>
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
                return (
                  <tr key={c.id}>
                    <td className="t-code-col" style={{ fontSize: 13 }}>{c.code}</td>
                    <td style={{ fontSize: 13 }}>
                      <div className="trn-cell-stack" style={{ minWidth: 0, maxWidth: '100%' }}>
                        <Link
                          to={`/teaching/curricula/${c.id}`}
                          className="t-course-table__link"
                          style={{
                            fontSize: 13,
                            display: 'block',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={c.title}
                        >
                          <strong>{c.title}</strong>
                        </Link>
                        {c.description && (
                          <div
                            className="t-muted"
                            title={c.description}
                            style={{
                              fontSize: 11,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              maxWidth: '100%',
                            }}
                          >
                            {c.description}
                          </div>
                        )}
                      </div>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <Badge kind="curriculumLifecycleStatus" value={effLifecycle}>
                        <span className="tabular-nums">
                          {label('curriculumLifecycleStatus', effLifecycle)}
                          {c.version ? ` (${/^v/i.test(c.version) ? c.version : `v${c.version}`})` : ''}
                        </span>
                      </Badge>
                    </td>
                    <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>{c.subjects_count}</td>
                    <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>{c.cohorts_count}</td>
                    <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>{tuition > 0 ? fmtMoneyNumber(tuition) : '—'}</td>
                    <td className="t-actions-col">
                      <div className="t-course-row-actions">
                        <Link
                          to={`/teaching/curricula/${c.id}`}
                          className="t-icon-action"
                          aria-label={`Xem chi tiết khung chương trình ${c.title}`}
                          title="Xem chi tiết khung chương trình"
                        >
                          <IconEye size={16} />
                        </Link>
                        <button
                          type="button"
                          className="t-icon-action"
                          disabled={!canEdit}
                          onClick={() => setEditingTarget(c)}
                          aria-label={`Chỉnh sửa khung chương trình ${c.title}`}
                          title={canEdit ? 'Chỉnh sửa khung chương trình' : 'Chỉ sửa được ở Bản nháp'}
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
                                ? 'Chỉ xóa được ở trạng thái Bản nháp'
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
      )}

      {creating && (
        <CurriculumCreateWizardModal
          onClose={closeCreate}
          onSaved={(created) => {
            closeCreate();
            setPage(1);
            list.reload();
            push('Đã tạo khung chương trình mới', `${created.code} · ${created.title}`, 'success');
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
