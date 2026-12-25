/**
 * Cấp 2 — Danh sách Khóa học (Program Cohorts).
 */
import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CohortSummary, masterApi } from '../../api';
import {
  ActionMenu,
  Badge,
  Btn,
  CodeChip,
  ConfirmDialog,
  ContentTypeSymbol,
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
import { IconEdit, IconEye, IconPlus, IconTrash } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import { COHORT_SORT_OPTIONS } from './cohortHelpers';
import { EditCohortModal } from './CohortModals';
import { CohortInitializeWizardModal } from '../curricula/CurriculumBlueprintPanels';

const COHORT_STATUS_SEGMENTS: SelectOption[] = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'DRAFT', label: 'Bản nháp' },
  { value: 'PLANNING', label: 'Lập kế hoạch' },
  { value: 'ACTIVE', label: 'Đang đào tạo' },
  { value: 'COMPLETED', label: 'Hoàn thành' },
];

export const CohortListPage: React.FC = () => {
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });

  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [curriculumId, setCurriculumId] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('updated_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [editTarget, setEditTarget] = useState<CohortSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CohortSummary | null>(null);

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

  const changeViewMode = (next: 'table' | 'grid') => {
    setViewMode(next);
  };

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

  const resetFilters = () => {
    setQ('');
    setCurriculumId('');
    setStatus('');
    setPage(1);
  };

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (dq.trim()) chips.push({ key: 'q', label: 'Từ khóa', valueLabel: dq.trim(), onRemove: () => { setQ(''); setPage(1); } });
    if (curriculumId) {
      const opt = curriculumOptions.find((o) => o.value === curriculumId);
      chips.push({ key: 'curr', label: 'Khung CT', valueLabel: opt?.label || curriculumId, onRemove: () => { setCurriculumId(''); setPage(1); } });
    }
    if (status) {
      const lbl = COHORT_STATUS_SEGMENTS.find((s) => s.value === status)?.label || status;
      chips.push({ key: 'status', label: 'Trạng thái', valueLabel: lbl, onRemove: () => { setStatus(''); setPage(1); } });
    }
    return chips;
  }, [dq, curriculumId, status, curriculumOptions]);

  const hasFilters = activeChips.length > 0;

  return (
    <div className="t-page">
      <PageHeader
        title="Khóa học"
        subtitle={list.data ? `Tổng ${list.data.total.toLocaleString('vi-VN')} khóa học` : undefined}
        actions={
          <Btn variant="primary" onClick={openCreate} icon={<IconPlus size={16} />}>
            Tạo khóa học
          </Btn>
        }
      />

      <div className="trn-filter-row">
        <div className="trn-filter-row__search">
          <SearchInput
            value={q}
            onChange={(v) => { setQ(v); setPage(1); }}
            placeholder="Tìm theo mã, tên khóa học, niên khóa, học kỳ..."
            label="Tìm kiếm khóa học"
          />
        </div>
        <div className="trn-filter-row__select">
          <SearchableSelect
            value={status}
            onChange={(val) => {
              setStatus(val);
              setPage(1);
            }}
            options={COHORT_STATUS_SEGMENTS}
            searchable={false}
            placeholder="Trạng thái"
            ariaLabel="Lọc theo trạng thái khóa học"
          />
        </div>
        <div className="trn-filter-row__select">
          <SearchableSelect
            value={curriculumId}
            onChange={(val) => { setCurriculumId(val); setPage(1); }}
            options={curriculumOptions}
            placeholder="Khung chương trình"
            searchPlaceholder="Tìm khung chương trình..."
            ariaLabel="Lọc theo khung chương trình"
          />
        </div>
        <div className="trn-filter-row__select">
          <SearchableSelect
            value={sort}
            onChange={(val) => { setSort(val); setPage(1); }}
            options={COHORT_SORT_OPTIONS}
            searchable={false}
            placeholder="Sắp xếp"
            ariaLabel="Sắp xếp danh sách khóa học"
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

      {list.loading && !list.data && <Loading rows={4} />}
      {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
      {list.data && sortedItems.length === 0 && (
        <EmptyState
          title={hasFilters ? 'Không có khóa học phù hợp bộ lọc' : 'Chưa có khóa học nào'}
          text={
            hasFilters
              ? 'Thử đổi từ khóa, khung chương trình hoặc đặt lại bộ lọc.'
              : 'Hãy tạo khóa học gắn với một Khung chương trình đã ban hành để bắt đầu ghi danh và mở lớp môn học.'
          }
          action={
            hasFilters ? (
              <Btn variant="secondary" onClick={resetFilters}>Đặt lại bộ lọc</Btn>
            ) : (
              <Btn variant="primary" onClick={openCreate} icon={<IconPlus size={16} />}>Tạo khóa học</Btn>
            )
          }
        />
      )}

      {list.data && sortedItems.length > 0 && viewMode === 'grid' && (
        <>
          <div className="trn-card-grid" aria-busy={list.loading}>
            {sortedItems.map((ch: CohortSummary) => {
              const canDelete = ch.can_delete ?? (ch.active_students_count === 0 && ch.subject_classes_count === 0);
              const dateRange = [ch.start_date ? fmtDate(ch.start_date) : '', ch.end_date ? fmtDate(ch.end_date) : '']
                .filter(Boolean)
                .join(' – ');
              return (
                <article key={ch.id} className="trn-entity-card edu-card-hover">
                  <div>
                    <div className="trn-entity-card__top" style={{ marginBottom: 12 }}>
                      <div className="trn-entity-card__head-left">
                        <ContentTypeSymbol kind="cohort" size="md" />
                        <CodeChip>{ch.code}</CodeChip>
                      </div>
                      <div className="trn-card-front-action" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Badge kind="cohort" value={ch.status} />
                        <ActionMenu
                          label={`Tùy chọn cho ${ch.title}`}
                          items={[
                            {
                              id: 'edit',
                              label: 'Chỉnh sửa khóa học',
                              icon: <IconEdit size={15} />,
                              onClick: () => setEditTarget(ch),
                            },
                            {
                              id: 'delete',
                              label: 'Xóa khóa học',
                              icon: <IconTrash size={15} />,
                              tone: 'danger',
                              disabled: !canDelete,
                              title: canDelete ? 'Xóa khóa học' : 'Không thể xóa khóa học đã có học viên hoặc lớp môn',
                              onClick: () => setDeleteTarget(ch),
                            },
                          ]}
                        />
                      </div>
                    </div>

                    <h3 className="trn-entity-card__title">
                      <Link to={`/teaching/cohorts/${ch.id}`} className="trn-stretched-link">
                        {ch.title}
                      </Link>
                    </h3>
                    <p className="trn-entity-card__desc">
                      {ch.curriculum ? `${ch.curriculum.code} · ${ch.curriculum.title}` : 'Chưa gắn khung CT'}
                      {dateRange ? ` · ${dateRange}` : ''}
                    </p>
                  </div>

                  <div className="trn-entity-card__meta">
                    <div className="trn-entity-card__stats">
                      <span><strong>{ch.active_students_count}</strong>/{ch.max_students ?? '—'} học viên</span>
                      <span>·</span>
                      <span><strong>{ch.subject_classes_count}</strong> lớp môn</span>
                    </div>
                    <span className="t-muted tabular-nums">{ch.academic_year || ''}</span>
                  </div>
                </article>
              );
            })}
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
        </>
      )}

      {list.data && sortedItems.length > 0 && viewMode === 'table' && (
        <div className="t-table-card" aria-busy={list.loading}>
          <div className="t-table-wrap t-class-list-wrap">
            <table
              className="t-table t-course-table t-sub-compact t-cohort-list-table"
              style={{ tableLayout: 'fixed', width: '100%', minWidth: 1060 }}
            >
              <colgroup>
                <col style={{ width: '15%' }} />
                <col style={{ width: '33%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '7%' }} />
                <col style={{ width: '7%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '10%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="t-code-col">Mã khóa học</th>
                  <th>Khóa học &amp; Khung CT</th>
                  <th className="t-date-col">Niên khóa &amp; Thời gian</th>
                  <th className="t-num-col">Học viên</th>
                  <th className="t-num-col">Số lớp</th>
                  <th>Trạng thái</th>
                  <th className="t-actions-col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {sortedItems.map((ch: CohortSummary) => {
                  const canDelete = ch.can_delete ?? (ch.active_students_count === 0 && ch.subject_classes_count === 0);
                  const dateRange = [ch.start_date ? fmtDate(ch.start_date) : '', ch.end_date ? fmtDate(ch.end_date) : '']
                    .filter(Boolean)
                    .join(' – ');
                  const verLabel = ch.curriculum_version_label || ch.curriculum?.version || '';
                  const termText = [ch.academic_year, ch.semester].filter(Boolean).join(' · ');
                  const curriculumText = ch.curriculum
                    ? `${ch.curriculum.title}${verLabel ? ` (${verLabel})` : ''}`
                    : '';
                  return (
                    <tr key={ch.id}>
                      <td className="t-code-col" style={{ fontSize: 13 }}>{ch.code}</td>
                      <td style={{ fontSize: 13 }}>
                        <div className="trn-cell-stack" style={{ minWidth: 0, maxWidth: '100%' }}>
                          <Link
                            to={`/teaching/cohorts/${ch.id}`}
                            className="t-course-table__link"
                            style={{
                              fontSize: 13,
                              display: 'block',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={ch.title}
                          >
                            <strong>{ch.title}</strong>
                          </Link>
                          {curriculumText && (
                            <div
                              className="t-muted"
                              title={curriculumText}
                              style={{
                                fontSize: 11,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                maxWidth: '100%',
                              }}
                            >
                              {curriculumText}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="t-date-col" style={{ fontSize: 13 }}>
                        <div className="trn-cell-stack" style={{ minWidth: 0, maxWidth: '100%' }}>
                          <span style={{ fontSize: 13 }}>{termText || '—'}</span>
                          {dateRange && (
                            <span className="t-muted tabular-nums" style={{ fontSize: 11 }}>
                              {dateRange}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>
                        {ch.active_students_count}
                        {ch.max_students ? `/${ch.max_students}` : ''}
                      </td>
                      <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>{ch.subject_classes_count}</td>
                      <td style={{ fontSize: 12 }}><Badge kind="cohort" value={ch.status} /></td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <Link
                            to={`/teaching/cohorts/${ch.id}`}
                            className="t-icon-action"
                            aria-label={`Xem chi tiết khóa học ${ch.title}`}
                            title="Xem chi tiết khóa học"
                          >
                            <IconEye size={16} />
                          </Link>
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
      )}

      {creating && (
        <CohortInitializeWizardModal
          onClose={closeCreate}
          onInitialized={() => {
            closeCreate();
            setPage(1);
            list.reload();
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
