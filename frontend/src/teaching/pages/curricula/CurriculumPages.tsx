/**
 * Cấp 1 — Quản lý Khung chương trình (Curricula) & Môn học trực thuộc.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import {
  Course,
  CurriculumDetail,
  CurriculumItem,
  CurriculumSubjectItem,
  masterApi,
  teachingApi,
} from '../../api';
import {
  Badge,
  Btn,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  errMsg,
  fmtDate,
  fmtDateTime,
  fmtMoney,
  useAsync,
  useDebounced,
  useToast,
} from '../../ui';
import { CohortInitializeWizardModal, CurriculumBlueprintWorkspace } from './CurriculumBlueprintPanels';
import { CurriculumFormModal } from './CurriculumFormModal';
import { CurriculumPloMatrixPanel } from './CurriculumPloMatrixPanel';
import { IconEdit, IconEye, IconRocket, IconTrash, IconPlus } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';

const CURRICULUM_STATUS_OPTIONS: SelectOption[] = [
  { value: '', label: 'Đang sử dụng (trừ ngừng áp dụng)' },
  { value: 'DRAFT', label: 'Đang biên soạn' },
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
                          <span className="t-version-pill tabular-nums">{c.version || '—'}</span>
                          <Badge kind="lifecycleStatus" value={effLifecycle} />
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
                                  : 'Chỉ có thể chỉnh sửa khung chương trình ở trạng thái Đang biên soạn'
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
                                  ? 'Chỉ có thể xóa khung chương trình ở trạng thái Đang biên soạn'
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
          </div>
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

export const CurriculumDetailPage: React.FC = () => {
  const { curriculumId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const detail = useAsync(() => masterApi.getCurriculum(curriculumId), [curriculumId]);
  useBreadcrumbTrail(detail.data ? [{ label: detail.data.code }] : []);
  const rawTab = sp.get('tab') || 'overview';
  const validTabs = new Set(['overview', 'structure', 'subjects', 'plo-matrix', 'sessions', 'cohorts', 'audit', 'lifecycle']);
  const tab = rawTab === 'outcomes' ? 'plo-matrix' : validTabs.has(rawTab) ? rawTab : 'overview';
  const setTab = (nextTab: string) => {
    const next = new URLSearchParams(sp);
    if (nextTab === 'overview') next.delete('tab');
    else next.set('tab', nextTab);
    setSp(next, { replace: true });
  };
  const [editingInfo, setEditingInfo] = useState(false);
  const [addingSubject, setAddingSubject] = useState(false);
  const [editingSubject, setEditingSubject] = useState<CurriculumSubjectItem | null>(null);
  const [openingWizard, setOpeningWizard] = useState(false);
  const [removingItem, setRemovingItem] = useState<{ id: string; title: string } | null>(null);
  const [creatingDraft, setCreatingDraft] = useState(false);

  if (detail.loading) return <div className="t-page"><Loading rows={6} /></div>;
  if (detail.error) return <div className="t-page"><ErrorState error={detail.error} onRetry={detail.reload} /></div>;
  const c = detail.data!;
  const effLifecycle = c.lifecycle_status || (c.status === 'ACTIVE' ? 'PUBLISHED' : c.status === 'ARCHIVED' ? 'DEPRECATED' : 'DRAFT');
  const isEditable = effLifecycle === 'DRAFT';
  const canEdit = c.capabilities.can_manage && isEditable;

  const handleStartNewDraft = async () => {
    setCreatingDraft(true);
    try {
      const r = await masterApi.transitionCurriculumLifecycle(c.id, { action: 'START_NEW_VERSION' });
      push('Đã tạo phiên bản nháp mới', `Phiên bản ${r.version || ''} sẵn sàng chỉnh sửa; các khóa cũ giữ nguyên snapshot đã ban hành.`, 'success');
      detail.reload();
    } catch (ex) {
      push('Không thể tạo phiên bản nháp', errMsg(ex), 'error');
    } finally {
      setCreatingDraft(false);
    }
  };

  return (
    <div className="t-page">
      <PageHeader
        title={
          <span className="t-title-inline">
            {c.title} <Badge kind="lifecycleStatus" value={effLifecycle} />
          </span>
        }
        subtitle={`Mã ${c.code} · Phiên bản ${c.version} · Hiệu lực ${fmtDate(c.effective_date)} · ${c.subjects.length} môn học`}
        actions={
          <>
            {canEdit && (
              <>
                <Btn onClick={() => setEditingInfo(true)}>Sửa tên & mô tả</Btn>
                <Btn onClick={() => setAddingSubject(true)} icon={<IconPlus size={16} />}>Thêm môn học vào khung</Btn>
              </>
            )}
            {c.capabilities.can_manage && effLifecycle === 'PUBLISHED' && (
              <>
                <Btn loading={creatingDraft} onClick={handleStartNewDraft} icon={<IconPlus size={16} />}>Mở phiên bản nháp mới</Btn>
                <Btn variant="primary" onClick={() => setOpeningWizard(true)}>
                  <IconRocket size={15} /> Mở lớp khóa học từ khung này
                </Btn>
              </>
            )}
          </>
        }
      />

      {!isEditable && (
        <div className="m-semantic-notice" data-tone={effLifecycle === 'PENDING_APPROVAL' ? 'warning' : 'info'} role="status">
          <div>
            <strong>
              {effLifecycle === 'PENDING_APPROVAL'
                ? 'Khung chương trình đang chờ phê duyệt ban hành (tạm khóa chỉnh sửa).'
                : effLifecycle === 'PUBLISHED'
                  ? 'Khung chương trình đã ban hành bất biến (bảo vệ snapshot của các lớp khóa học).'
                  : 'Khung chương trình đã ngừng áp dụng.'}
            </strong>{' '}
            {effLifecycle === 'PUBLISHED' && 'Khi cần cập nhật chương trình, vui lòng tạo phiên bản nháp mới thay vì sửa trực tiếp.'}
            {effLifecycle === 'PENDING_APPROVAL' && 'Người có thẩm quyền có thể phê duyệt ban hành hoặc trả về bản nháp trong tab "Phiên bản & Ban hành".'}
          </div>
        </div>
      )}

      <div className="t-split">
        <nav className="t-sidenav" aria-label="Mục quản lý khung chương trình">
          {([
            { id: 'overview', label: 'Chi tiết khung chương trình' },
            { id: 'structure', label: 'Giai đoạn & Tiên quyết', count: c.subjects.length },
            { id: 'subjects', label: 'Danh sách môn học', count: c.subjects.length },
            {
              id: 'plo-matrix',
              label: (
                <span>
                  Chuẩn đầu ra &amp; Ma trận <span className="t-nowrap">PLO–CLO</span>
                </span>
              ),
            },
            { id: 'sessions', label: 'Chia buổi học' },
            { id: 'cohorts', label: 'Khóa học áp dụng', count: c.cohorts.length },
            { id: 'audit', label: 'Lịch sử', count: c.audit_logs.length },
            { id: 'lifecycle', label: 'Phiên bản & Ban hành' },
          ] as Array<{ id: string; label: React.ReactNode; count?: number }>).map((s) => (
            <button key={s.id} type="button" aria-current={tab === s.id} onClick={() => setTab(s.id)}>
              {s.label}
              <span className="t-sub tabular-nums" style={{ margin: 0 }}>
                {s.count !== undefined ? s.count : ''}
              </span>
            </button>
          ))}
        </nav>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
          {(tab === 'overview' || tab === 'structure' || tab === 'sessions' || tab === 'lifecycle') && (
            <CurriculumBlueprintWorkspace
              curriculumId={c.id}
              section={tab}
              onChanged={detail.reload}
              onOpenAddSubject={() => setAddingSubject(true)}
            />
          )}

          {tab === 'plo-matrix' && (
            <CurriculumPloMatrixPanel curriculumId={c.id} onChanged={detail.reload} />
          )}

          {tab === 'subjects' && (
            <Card
              title="Danh sách môn học trong khung"
              actions={canEdit && (
                <Btn small variant="primary" onClick={() => setAddingSubject(true)} icon={<IconPlus size={14} />}>
                  Thêm môn học vào khung
                </Btn>
              )}
              padded={false}
            >
              {c.subjects.length === 0 ? (
                <div style={{ padding: 24 }}>
                  <EmptyState
                    title="Khung chương trình chưa có môn học"
                    text="Hãy thêm các môn học hiện có vào khung để chuẩn bị mở Lớp khóa học."
                    action={canEdit ? <Btn variant="primary" onClick={() => setAddingSubject(true)} icon={<IconPlus size={16} />}>Thêm môn học</Btn> : undefined}
                  />
                </div>
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table t-course-table t-sub-compact">
                    <thead>
                      <tr>
                        <th>Giai đoạn / Học kỳ</th>
                        <th>Môn học</th>
                        <th>Trạng thái &amp; Phiên bản</th>
                        <th className="t-num-col">Thời lượng</th>
                        <th>Loại</th>
                        <th>Ghi chú</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.subjects.map((s) => {
                        const stageText = s.stage_title
                          ? (s.stage_code ? `${s.stage_code} · ${s.stage_title}` : s.stage_title)
                          : `Học kỳ ${s.semester_order}`;
                        const verText = s.course_version_code || (s.latest_version_number ? `v${s.latest_version_number}.0` : 'v2026.1');
                        return (
                          <tr key={s.id}>
                            <td style={{ minWidth: 112 }}>
                              <strong>{stageText}</strong>
                            </td>
                            <td style={{ minWidth: 180 }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <span className="t-code-plain tabular-nums">{s.course_code}</span>
                                  <Link to={`/teaching/courses/${s.course_id}`} className="t-course-table__link">
                                    <strong>{s.course_title}</strong>
                                  </Link>
                                </div>
                                <div className="t-muted t-small">
                                  {s.instructor_name || 'Chưa phân công'}
                                  {s.department_name ? ` · ${s.department_name}` : ''}
                                </div>
                              </div>
                            </td>
                            <td>
                              <div className="t-inline-pills">
                                <Badge kind="course" value={s.course_status} />
                                <span className="t-version-pill tabular-nums">{verText}</span>
                              </div>
                            </td>
                            <td className="t-num-col tabular-nums t-nowrap">
                              <strong>{s.planned_periods} tiết</strong>
                              <div className="t-sub t-nowrap tabular-nums" style={{ margin: 0 }}>{s.planned_hours} giờ</div>
                            </td>
                            <td className="t-nowrap">{s.is_mandatory ? 'Bắt buộc' : 'Tự chọn'}</td>
                            <td className="t-small">{s.note || '—'}</td>
                            <td className="t-actions-col">
                              {canEdit ? (
                                <div className="t-course-row-actions">
                                  <button
                                    type="button"
                                    className="t-icon-action"
                                    onClick={() => setEditingSubject(s)}
                                    aria-label={`Chỉnh sửa môn ${s.course_title}`}
                                    title="Chỉnh sửa thông tin môn trong khung"
                                  >
                                    <IconEdit size={16} />
                                  </button>
                                  <button
                                    type="button"
                                    className="t-icon-action t-icon-action--danger"
                                    onClick={() => setRemovingItem({ id: s.id, title: s.course_title })}
                                    aria-label={`Gỡ môn ${s.course_title}`}
                                    title="Gỡ môn khỏi khung"
                                  >
                                    <IconTrash size={16} />
                                  </button>
                                </div>
                              ) : (
                                <span className="t-muted t-small">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'cohorts' && (
            <Card
              title="Các Khóa học đang áp dụng khung chương trình này"
              actions={<Link className="t-btn t-btn--secondary t-btn--small" to="/teaching/cohorts">Quản lý khóa học</Link>}
            >
              {c.cohorts.length === 0 ? (
                <EmptyState title="Chưa có khóa học nào" text="Tạo một khóa học mới từ mục Khóa học và chọn khung chương trình này." />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Mã khóa</th>
                        <th>Tên khóa học</th>
                        <th>Niên khóa / Kỳ</th>
                        <th>Học viên thực tế</th>
                        <th>Số môn học</th>
                        <th>Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.cohorts.map((ch) => (
                        <tr key={ch.id}>
                          <td><span className="t-code-plain tabular-nums">{ch.code}</span></td>
                          <td><Link to={`/teaching/cohorts/${ch.id}`} className="t-row-link"><strong>{ch.title}</strong></Link></td>
                          <td>{ch.academic_year || '—'} · {ch.semester || '—'}</td>
                          <td className="tabular-nums">{ch.active_students_count}</td>
                          <td className="tabular-nums">{ch.subject_classes_count}</td>
                          <td><Badge kind="cohort" value={ch.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'audit' && (
            <Card title="Nhật ký chỉnh sửa khung chương trình">
              {c.audit_logs.length === 0 ? (
                <EmptyState title="Chưa có nhật ký thay đổi" />
              ) : (
                <ul className="t-list">
                  {c.audit_logs.map((log) => (
                    <li key={log.id} className="t-list-item">
                      <div>
                        <strong>{log.action}</strong>
                        <div className="t-muted t-small">Thực hiện bởi {log.actor_name} · {fmtDateTime(log.created_at)}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      </div>

      {editingInfo && (
        <CurriculumFormModal
          curr={c}
          onClose={() => setEditingInfo(false)}
          onSaved={() => {
            setEditingInfo(false);
            push('Đã cập nhật khung chương trình', '', 'success');
            detail.reload();
          }}
        />
      )}

      {openingWizard && (
        <CohortInitializeWizardModal
          defaultCurriculumId={c.id}
          onClose={() => setOpeningWizard(false)}
          onInitialized={(cohortId) => {
            setOpeningWizard(false);
            nav(`/teaching/cohorts/${cohortId}`);
          }}
        />
      )}

      {addingSubject && (
        <AddSubjectModal
          curriculum={c}
          onClose={() => setAddingSubject(false)}
          onAdded={() => {
            setAddingSubject(false);
            push('Đã gắn môn học vào khung chương trình', '', 'success');
            detail.reload();
          }}
        />
      )}

      {editingSubject && (
        <AddSubjectModal
          curriculum={c}
          editingSubject={editingSubject}
          onClose={() => setEditingSubject(null)}
          onAdded={() => {
            setEditingSubject(null);
            push('Đã cập nhật môn học trong khung chương trình', '', 'success');
            detail.reload();
          }}
        />
      )}

      {removingItem && (
        <ConfirmDialog
          title="Gỡ môn học khỏi khung chương trình?"
          message={<>Môn <strong>{removingItem.title}</strong> sẽ bị gỡ khỏi khung chương trình. Các lớp môn học đang học hiện tại vẫn giữ nguyên nếu đã khởi tạo.</>}
          confirmLabel="Gỡ khỏi khung"
          danger
          onCancel={() => setRemovingItem(null)}
          onConfirm={async () => {
            await masterApi.removeCurriculumSubject(c.id, removingItem.id);
            setRemovingItem(null);
            push('Đã gỡ môn học', '', 'info');
            detail.reload();
          }}
        />
      )}
    </div>
  );
};

const AddSubjectModal: React.FC<{
  curriculum: CurriculumDetail;
  editingSubject?: CurriculumSubjectItem;
  onClose: () => void;
  onAdded: () => void;
}> = ({
  curriculum,
  editingSubject,
  onClose,
  onAdded,
}) => {
  const isEditing = Boolean(editingSubject);
  const courses = useAsync(() => (isEditing ? Promise.resolve(null) : teachingApi.courses({ page_size: 100 })), [isEditing]);
  const bpReq = useAsync(() => masterApi.getCurriculumBlueprint(curriculum.id), [curriculum.id]);
  const stageList = useMemo(() => bpReq.data?.stages || curriculum.stages || [], [bpReq.data?.stages, curriculum.stages]);

  const existingIds = useMemo(() => new Set(curriculum.subjects.map((s) => s.course_id)), [curriculum.subjects]);
  const availableCourses = useMemo(
    () => (courses.data?.items || []).filter((c: Course) => !existingIds.has(c.id)),
    [courses.data, existingIds]
  );

  const [courseId, setCourseId] = useState(editingSubject?.course_id || '');
  const [stageId, setStageId] = useState<string>(editingSubject?.stage_id || '');
  const [plannedPeriods, setPlannedPeriods] = useState(editingSubject?.planned_periods ?? 30);
  const [minutesPerPeriod, setMinutesPerPeriod] = useState(45);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [isMandatory, setIsMandatory] = useState(editingSubject ? editingSubject.is_mandatory : true);
  const [note, setNote] = useState(editingSubject?.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const selectedCourseId = isEditing ? editingSubject!.course_id : (courseId || availableCourses[0]?.id || '');

  useEffect(() => {
    if (!isEditing && !stageId && stageList.length > 0) {
      setStageId(stageList[0].id);
    }
  }, [isEditing, stageId, stageList]);

  useEffect(() => {
    if (!selectedCourseId) return;
    let cancelled = false;
    setLoadingProfile(true);
    masterApi
      .getCourseTrainingProfile(selectedCourseId)
      .then((res) => {
        if (cancelled) return;
        const c = res.course;
        const mins = Number(c.minutes_per_period || 45);
        setMinutesPerPeriod(mins > 0 ? mins : 45);
        if (!isEditing) {
          const classPeriods = Number(c.theory_periods || 0) + Number(c.practice_periods || 0);
          const periods = classPeriods > 0 ? classPeriods : Number(c.total_periods || 30);
          setPlannedPeriods(periods > 0 ? periods : 30);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setMinutesPerPeriod(45);
        if (!isEditing) setPlannedPeriods(30);
      })
      .finally(() => {
        if (!cancelled) setLoadingProfile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCourseId, isEditing]);

  const computedHours = useMemo(
    () => Math.round(((Math.max(0, Number(plannedPeriods) || 0) * Math.max(1, minutesPerPeriod)) / 60) * 10) / 10,
    [plannedPeriods, minutesPerPeriod]
  );

  const courseOptions = useMemo<SelectOption[]>(
    () => availableCourses.map((c) => ({ value: c.id, code: c.code, label: c.title })),
    [availableCourses]
  );

  const stageOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Chưa gắn nhóm / giai đoạn' },
      ...stageList.map((st) => ({ value: st.id, code: st.code, label: st.title })),
    ],
    [stageList]
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId) {
      setErr('Vui lòng chọn một môn học.');
      return;
    }
    setBusy(true);
    setErr(null);
    const stageIdx = stageList.findIndex((st) => st.id === stageId);
    const derivedSemester = stageIdx >= 0 ? Math.min(12, stageIdx + 1) : (editingSubject?.semester_order || 1);
    try {
      if (isEditing && editingSubject) {
        await masterApi.updateCurriculumSubject(curriculum.id, editingSubject.id, {
          stage_id: stageId || null,
          semester_order: derivedSemester,
          planned_periods: Number(plannedPeriods) || 30,
          planned_hours: computedHours,
          is_mandatory: isMandatory,
          note: note.trim(),
        });
      } else {
        await masterApi.addCurriculumSubject(curriculum.id, {
          course_id: selectedCourseId,
          stage_id: stageId || null,
          semester_order: derivedSemester,
          planned_periods: Number(plannedPeriods) || 30,
          planned_hours: computedHours,
          is_mandatory: isMandatory,
          note: note.trim(),
        });
      }
      onAdded();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isEditing ? 'Chỉnh sửa môn học trong khung chương trình' : 'Thêm môn học vào khung chương trình'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="curr-add-subj" loading={busy} disabled={(!isEditing && availableCourses.length === 0) || loadingProfile}>
            {isEditing ? 'Lưu thay đổi' : 'Thêm vào khung'}
          </Btn>
        </>
      }
    >
      {!isEditing && courses.loading && <Loading rows={2} />}
      {!isEditing && !courses.loading && availableCourses.length === 0 ? (
        <EmptyState title="Không còn môn học chưa gắn" text="Tất cả môn học hiện có đã nằm trong khung chương trình này." />
      ) : (
        <form id="curr-add-subj" className="t-form-grid" onSubmit={submit}>
          {isEditing && editingSubject ? (
            <Field label="Môn học" wide>
              <input
                className="t-input"
                value={`${editingSubject.course_code} — ${editingSubject.course_title}`}
                readOnly
                disabled
              />
            </Field>
          ) : (
            <Field label="Chọn môn học" required wide asDiv>
              <SearchableSelect
                value={selectedCourseId}
                onChange={(val) => setCourseId(val)}
                options={courseOptions}
                placeholder="Chọn môn học..."
                searchPlaceholder="Tìm theo mã hoặc tên môn học..."
                ariaLabel="Chọn môn học"
              />
            </Field>
          )}
          <Field
            label="Nhóm / Giai đoạn"
            hint={stageList.length === 0 ? 'Chưa có giai đoạn — có thể tạo thêm trong tab "Giai đoạn & Tiên quyết"' : undefined}
            asDiv
          >
            <SearchableSelect
              value={stageId}
              onChange={(val) => setStageId(val)}
              options={stageOptions}
              searchable={stageList.length > 5}
              placeholder="Chọn nhóm / giai đoạn..."
              searchPlaceholder="Tìm nhóm / giai đoạn..."
              ariaLabel="Nhóm / Giai đoạn"
            />
          </Field>
          <Field label="Loại môn học" asDiv>
            <SearchableSelect
              value={isMandatory ? '1' : '0'}
              onChange={(val) => setIsMandatory(val === '1')}
              options={[
                { value: '1', label: 'Bắt buộc' },
                { value: '0', label: 'Tự chọn' },
              ]}
              searchable={false}
              ariaLabel="Loại môn học"
            />
          </Field>
          <Field label="Số tiết dự kiến" hint={loadingProfile ? 'Đang lấy định mức từ môn học...' : `Tự động lấy từ môn học (${minutesPerPeriod} phút/tiết) — có thể điều chỉnh`}>
            <input
              type="number"
              min={1}
              max={500}
              className="t-input tabular-nums"
              value={plannedPeriods}
              onChange={(e) => setPlannedPeriods(Number(e.target.value))}
              disabled={loadingProfile}
            />
          </Field>
          <Field label="Số giờ học" hint="Tự động quy đổi theo số tiết dự kiến (chỉ xem)">
            <input
              type="text"
              className="t-input tabular-nums"
              value={loadingProfile ? 'Đang tính...' : `${computedHours} giờ`}
              readOnly
              disabled
              aria-label="Số giờ học (chỉ xem)"
            />
          </Field>
          <Field label="Ghi chú" wide>
            <input className="t-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </Field>
          {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
        </form>
      )}
    </Modal>
  );
};
