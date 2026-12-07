/**
 * Cấp 2 — Quản lý khóa học (Program Cohorts) với 8 tab đầy đủ
 * và đồng bộ quân số xuống các Lớp môn học (Cấp 3) giữ nguyên học viên học bù/học lại.
 */
import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import {
  ClassStatus,
  CohortDetail,
  CohortStatus,
  CohortStudentProgressRow,
  CohortSummary,
  CurriculumItem,
  DeliveryMode,
  masterApi,
  saveBlob,
  teachingApi,
} from '../../api';
import { Badge,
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
  ProgressMeter,
  SearchInput,
  StatCard,
  Tabs,
  errMsg,
  fmtDate,
  fmtDateTime,
  todayVn,
  useAsync,
  useDebounced,
  useToast, UiSelect } from '../../ui';
import { CohortInitializeWizardModal } from './CurriculumBlueprintPanels';
import { IconCheck, IconEdit, IconEye, IconRocket, IconTrash, IconPlus } from '../../components/Icons';
import { MultiSearchSelect, SearchableSelect, SelectOption } from '../../components/SearchableSelect';

const COHORT_STATUS_OPTIONS: SelectOption[] = [
  { value: '', label: 'Đang sử dụng (trừ lưu trữ)' },
  { value: 'DRAFT', label: 'Bản nháp' },
  { value: 'ACTIVE', label: 'Đang đào tạo' },
  { value: 'COMPLETED', label: 'Đã hoàn thành' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ' },
  { value: 'ALL', label: 'Tất cả trạng thái' },
];

const COHORT_SORT_OPTIONS: SelectOption[] = [
  { value: 'updated_desc', label: 'Thứ tự mới nhất' },
  { value: 'updated_asc', label: 'Thứ tự cũ nhất' },
  { value: 'title_asc', label: 'Thứ tự A → Z' },
];

const DELIVERY_MODE_OPTIONS: SelectOption[] = [
  { value: 'HYBRID', label: 'Kết hợp (Hybrid)' },
  { value: 'OFFLINE', label: 'Trực tiếp' },
  { value: 'ONLINE', label: 'Trực tuyến' },
];

const CLASS_STATUS_OPTIONS: SelectOption[] = [
  { value: 'DRAFT', label: 'Nháp' },
  { value: 'UPCOMING', label: 'Sắp diễn ra' },
  { value: 'ACTIVE', label: 'Đang học' },
  { value: 'COMPLETED', label: 'Đã kết thúc' },
  { value: 'CANCELLED', label: 'Đã hủy' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ' },
];

const COHORT_STATUS_LABELS: Record<CohortStatus, string> = {
  DRAFT: 'Bản nháp',
  ACTIVE: 'Đang đào tạo',
  COMPLETED: 'Đã hoàn thành',
  ARCHIVED: 'Đã lưu trữ',
};

function getCohortTransitionState(status: CohortStatus, startDate: string | null, endDate: string | null) {
  const today = todayVn();
  const canStart = status === 'DRAFT' && Boolean(startDate) && today >= String(startDate);
  const startBlockedReason =
    status !== 'DRAFT'
      ? ''
      : !startDate
        ? 'Cần thiết lập ngày bắt đầu trước khi chuyển sang Đang đào tạo.'
        : today < startDate
          ? `Chỉ chuyển sang Đang đào tạo khi đến ngày bắt đầu (${fmtDate(startDate)}).`
          : '';

  const canComplete = status === 'ACTIVE' && Boolean(endDate) && today >= String(endDate);
  const completeBlockedReason =
    status !== 'ACTIVE'
      ? ''
      : !endDate
        ? 'Cần thiết lập ngày kết thúc trước khi chuyển sang Hoàn thành.'
        : today < endDate
          ? `Chỉ chuyển sang Hoàn thành khi kết thúc khóa học (${fmtDate(endDate)}).`
          : '';

  return { today, canStart, startBlockedReason, canComplete, completeBlockedReason };
}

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
  const [wizardOpen, setWizardOpen] = useState(false);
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
        subtitle="Quản lý danh sách khóa đào tạo theo khung chương trình, sĩ số học viên, lớp môn học và vòng đời đào tạo."
        actions={
          <div className="t-actions">
            <Btn variant="primary" onClick={() => setCreating(true)} icon={<IconPlus size={16} />}>Tạo khóa học</Btn>
            {/* <Btn variant="primary" onClick={() => setWizardOpen(true)}>
              <IconRocket size={15} /> Khởi tạo khóa học (5 bước)
            </Btn> */}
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
          <div className="t-card t-card--flush t-table-wrap" aria-busy={list.loading}>
            <table className="t-table t-course-table">
              <thead>
                <tr>
                  <th>Niên khóa</th>
                  <th>Tên khóa học</th>
                  <th>Khung chương trình</th>
                  <th className="t-num-col">Sĩ số học viên</th>
                  <th className="t-num-col">Lớp môn học</th>
                  <th>Trạng thái</th>
                  <th className="t-actions-col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {sortedItems.map((ch: CohortSummary) => {
                  const canDelete = ch.can_delete ?? (ch.active_students_count === 0 && ch.subject_classes_count === 0);
                  return (
                    <tr key={ch.id}>
                      <td style={{ minWidth: 120 }}>
                        <strong className="t-nowrap">{ch.semester || '—'}</strong>
                        {ch.academic_year && <div className="t-muted t-small t-nowrap tabular-nums">{ch.academic_year}</div>}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span className="t-code-plain tabular-nums">{ch.code}</span>
                            <Link to={`/teaching/cohorts/${ch.id}`} className="t-course-table__link">
                              <strong>{ch.title}</strong>
                            </Link>
                          </div>
                          {(ch.start_date || ch.end_date) && (
                            <div className="t-muted t-small tabular-nums">
                              {fmtDate(ch.start_date)} – {fmtDate(ch.end_date)}
                            </div>
                          )}
                        </div>
                      </td>
                      <td style={{ minWidth: 260 }}>
                        {ch.curriculum ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span className="t-code-plain tabular-nums">{ch.curriculum.code}</span>
                              <Link to={`/teaching/curricula/${ch.curriculum.id}`} className="t-course-table__link">
                                {ch.curriculum.title.split(/(\d{4}[–-]\d{4})/).map((part, idx) =>
                                  /^\d{4}[–-]\d{4}$/.test(part) ? (
                                    <span key={idx} className="t-nowrap">{part}</span>
                                  ) : (
                                    <React.Fragment key={idx}>{part}</React.Fragment>
                                  )
                                )}
                              </Link>
                            </div>
                            {(ch.curriculum_version_label || ch.curriculum.version) && (
                              <div className="t-muted t-small tabular-nums">
                                Phiên bản {ch.curriculum_version_label || ch.curriculum.version}
                              </div>
                            )}
                          </div>
                        ) : '—'}
                      </td>
                      <td className="t-num-col tabular-nums t-nowrap">
                        <strong>{ch.active_students_count}</strong> / {ch.max_students ?? '—'}
                      </td>
                      <td className="t-num-col tabular-nums t-nowrap">{ch.subject_classes_count} lớp</td>
                      <td>
                        <Badge kind="cohort" value={ch.status} />
                      </td>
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

      {wizardOpen && (
        <CohortInitializeWizardModal
          onClose={() => setWizardOpen(false)}
          onInitialized={(cohortId) => {
            setWizardOpen(false);
            nav(`/teaching/cohorts/${cohortId}`);
          }}
        />
      )}
    </div>
  );
};

const CreateCohortModal: React.FC<{ onClose: () => void; onCreated: (c: CohortSummary) => void }> = ({
  onClose,
  onCreated,
}) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const curricula = useAsync(() => masterApi.listCurricula({ status: 'PUBLISHED', page_size: 100 }), []);
  const [curriculumId, setCurriculumId] = useState('');
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [semester, setSemester] = useState('HK1');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('HYBRID');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [maxStudents, setMaxStudents] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const items: CurriculumItem[] = (curricula.data?.items || []).filter(
    (curr) => curr.status === 'ACTIVE' && (curr.lifecycle_status || 'PUBLISHED') === 'PUBLISHED'
  );

  const curriculumSelectOptions = useMemo<SelectOption[]>(
    () =>
      items.map((curr) => ({
        value: curr.id,
        code: curr.code,
        label: `${curr.title} (${curr.version})`,
      })),
    [items]
  );

  const selectedCurriculumId = curriculumId || items[0]?.id || '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCurriculumId) {
      setErr('Cần có ít nhất 1 Khung chương trình ở trạng thái "Đã ban hành" trước khi mở khóa học.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const created = await masterApi.createCohort({
        curriculum_id: selectedCurriculumId,
        code: code.trim(),
        title: title.trim(),
        academic_year: academicYear.trim(),
        semester: semester.trim(),
        delivery_mode: deliveryMode,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        max_students: maxStudents ? Number(maxStudents) : undefined,
        status: 'DRAFT',
      });
      onCreated(created);
    } catch (ex) {
      setErr(errMsg(ex));
      push('Không thể tạo khóa học', errMsg(ex), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo khóa học mới"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="cohort-create-form" loading={busy} disabled={items.length === 0}>
            Tạo khóa học
          </Btn>
        </>
      }
    >
      {curricula.loading && <Loading rows={2} />}
      {!curricula.loading && items.length === 0 ? (
        <EmptyState title="Chưa có Khung chương trình Đã ban hành" text="Chỉ Khung chương trình ở trạng thái Đã ban hành mới được mở khóa học." />
      ) : (
        <form id="cohort-create-form" className="t-form-grid" onSubmit={submit}>
          <Field label="Khung chương trình đã ban hành" required wide asDiv>
            <SearchableSelect
              value={selectedCurriculumId}
              onChange={setCurriculumId}
              options={curriculumSelectOptions}
              placeholder="Chọn khung chương trình..."
              searchPlaceholder="Tìm theo mã hoặc tên khung..."
              ariaLabel="Khung chương trình đã ban hành"
            />
          </Field>
          <Field label="Mã khóa học" required>
            <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="VD: K26-TOAN5-A" />
          </Field>
          <Field label="Hình thức đào tạo" asDiv>
            <SearchableSelect
              value={deliveryMode}
              onChange={(val) => setDeliveryMode(val as DeliveryMode)}
              options={DELIVERY_MODE_OPTIONS}
              searchable={false}
              ariaLabel="Hình thức đào tạo"
            />
          </Field>
          <Field label="Tên khóa học" required wide>
            <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </Field>
          <Field label="Niên khóa">
            <input className="t-input" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} placeholder="VD: 2026-2027" />
          </Field>
          <Field label="Giai đoạn / Học kỳ">
            <input className="t-input" value={semester} onChange={(e) => setSemester(e.target.value)} placeholder="VD: HK1, Đợt 1..." />
          </Field>
          <Field label="Ngày bắt đầu">
            <input type="date" className="t-input tabular-nums" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="Ngày kết thúc">
            <input type="date" className="t-input tabular-nums" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
          <Field label="Sĩ số tối đa">
            <input type="number" min={1} max={1000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="VD: 35" />
          </Field>
          <Field
            label="Trạng thái ban đầu"
            asDiv
            hint="Khóa mới luôn khởi tạo ở Bản nháp; sau đó có thể chuyển Đang đào tạo khi đến ngày bắt đầu, Hoàn thành khi kết thúc hoặc chuyển sang Lưu trữ."
          >
            <div style={{ display: 'flex', alignItems: 'center', minHeight: 44 }}>
              <Badge kind="cohort" value="DRAFT" />
            </div>
          </Field>
          {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
        </form>
      )}
    </Modal>
  );
};

const EditCohortModal: React.FC<{
  cohort: CohortSummary;
  onClose: () => void;
  onSaved: () => void;
}> = ({ cohort, onClose, onSaved }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const [title, setTitle] = useState(cohort.title);
  const [academicYear, setAcademicYear] = useState(cohort.academic_year || '');
  const [semester, setSemester] = useState(cohort.semester || '');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(cohort.delivery_mode || 'HYBRID');
  const [startDate, setStartDate] = useState(cohort.start_date || '');
  const [endDate, setEndDate] = useState(cohort.end_date || '');
  const [maxStudents, setMaxStudents] = useState(cohort.max_students ? String(cohort.max_students) : '');
  const [editStatus, setEditStatus] = useState<CohortStatus>(cohort.status);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const transition = getCohortTransitionState(cohort.status, startDate || null, endDate || null);

  const manualStatusOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = [{ value: cohort.status, label: `${COHORT_STATUS_LABELS[cohort.status]} (giữ nguyên)` }];
    if (cohort.status !== 'ARCHIVED') {
      opts.push({ value: 'ARCHIVED', label: 'Đã lưu trữ' });
    } else {
      opts.push({ value: 'DRAFT', label: 'Khôi phục về Bản nháp' });
    }
    return opts;
  }, [cohort.status]);

  const persistCohort = async (overrideStatus?: CohortStatus) => {
    setBusy(true);
    setErr(null);
    const nextStatus = overrideStatus ?? editStatus;
    try {
      await masterApi.updateCohort(cohort.id, {
        title: title.trim(),
        academic_year: academicYear.trim(),
        semester: semester.trim(),
        delivery_mode: deliveryMode,
        start_date: startDate || null,
        end_date: endDate || null,
        max_students: maxStudents ? Number(maxStudents) : null,
        status: nextStatus,
      });
      push(
        overrideStatus === 'ACTIVE'
          ? 'Đã chuyển khóa học sang Đang đào tạo'
          : overrideStatus === 'COMPLETED'
            ? 'Đã chuyển khóa học sang Hoàn thành'
            : 'Đã cập nhật thông tin khóa học',
        '',
        'success'
      );
      onSaved();
    } catch (ex) {
      setErr(errMsg(ex));
      push('Không cập nhật được khóa học', errMsg(ex), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Chỉnh sửa khóa học — ${cohort.code}`}
      onClose={onClose}
      width={620}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="cohort-edit-form" loading={busy}>
            Lưu thay đổi
          </Btn>
        </>
      }
    >
      <form
        id="cohort-edit-form"
        className="t-form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          persistCohort();
        }}
      >
        <Field label="Tên khóa học" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
        </Field>
        <Field label="Niên khóa">
          <input className="t-input" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} placeholder="VD: 2026-2027" />
        </Field>
        <Field label="Giai đoạn / Học kỳ">
          <input className="t-input" value={semester} onChange={(e) => setSemester(e.target.value)} placeholder="VD: HK1" />
        </Field>
        <Field label="Hình thức đào tạo" asDiv>
          <SearchableSelect
            value={deliveryMode}
            onChange={(val) => setDeliveryMode(val as DeliveryMode)}
            options={DELIVERY_MODE_OPTIONS}
            searchable={false}
            ariaLabel="Hình thức đào tạo"
          />
        </Field>
        <Field label="Sĩ số tối đa">
          <input type="number" min={1} max={2000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="Không giới hạn" />
        </Field>
        <Field label="Ngày bắt đầu">
          <input type="date" className="t-input tabular-nums" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Ngày kết thúc">
          <input type="date" className="t-input tabular-nums" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        <Field label="Trạng thái / Lưu trữ" wide asDiv>
          <SearchableSelect
            value={editStatus}
            onChange={(val) => setEditStatus(val as CohortStatus)}
            options={manualStatusOptions}
            searchable={false}
            ariaLabel="Trạng thái khóa học"
          />
        </Field>

        {(cohort.status === 'DRAFT' || cohort.status === 'ACTIVE') && (
          <div className="t-field t-field--wide">
            <div
              className="m-semantic-notice"
              data-tone={
                (cohort.status === 'DRAFT' && transition.canStart) || (cohort.status === 'ACTIVE' && transition.canComplete)
                  ? 'info'
                  : 'warning'
              }
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <strong>Chuyển trạng thái theo lịch đào tạo</strong>
                <span className="t-small">
                  {cohort.status === 'DRAFT'
                    ? transition.canStart
                      ? `Đã đến ngày bắt đầu (${fmtDate(startDate)}) — có thể chuyển sang Đang đào tạo.`
                      : transition.startBlockedReason
                    : transition.canComplete
                      ? `Đã kết thúc khóa học (${fmtDate(endDate)}) — có thể chuyển sang Hoàn thành.`
                      : transition.completeBlockedReason}
                </span>
              </div>
              {cohort.status === 'DRAFT' ? (
                <Btn
                  type="button"
                  small
                  variant="primary"
                  loading={busy}
                  disabled={!transition.canStart}
                  onClick={() => persistCohort('ACTIVE')}
                >
                  <IconCheck size={14} /> Chuyển sang Đang đào tạo
                </Btn>
              ) : (
                <Btn
                  type="button"
                  small
                  variant="primary"
                  loading={busy}
                  disabled={!transition.canComplete}
                  onClick={() => persistCohort('COMPLETED')}
                >
                  <IconCheck size={14} /> Chuyển sang Hoàn thành
                </Btn>
              )}
            </div>
          </div>
        )}

        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};

export const CohortDetailPage: React.FC = () => {
  const { cohortId = '' } = useParams();
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const detail = useAsync(() => masterApi.getCohort(cohortId), [cohortId]);
  useBreadcrumbTrail(detail.data ? [{ label: detail.data.code }] : []);
  const allCohorts = useAsync(() => masterApi.listCohorts({ page_size: 100 }), []);
  const [tab, setTab] = useState('students');
  const [busyAction, setBusyAction] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [creatingClass, setCreatingClass] = useState(false);
  const [editingClass, setEditingClass] = useState<CohortDetail['subject_classes'][number] | null>(null);
  const [openingClass, setOpeningClass] = useState<CohortDetail['subject_classes'][number] | null>(null);
  const [deletingClass, setDeletingClass] = useState<CohortDetail['subject_classes'][number] | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<CohortStudentProgressRow | null>(null);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [transferTarget, setTransferTarget] = useState<CohortStudentProgressRow | null>(null);
  const [targetCohortId, setTargetCohortId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [editingCohort, setEditingCohort] = useState(false);

  if (detail.loading) return <div className="t-page"><Loading rows={6} /></div>;
  if (detail.error) return <div className="t-page"><ErrorState error={detail.error} onRetry={detail.reload} /></div>;
  const c: CohortDetail = detail.data!;

  const otherCohorts = (allCohorts.data?.items || []).filter((x) => x.id !== c.id);
  const transition = getCohortTransitionState(c.status, c.start_date, c.end_date);

  const handleTransitionStatus = async (nextStatus: 'ACTIVE' | 'COMPLETED') => {
    setBusyAction(true);
    try {
      await masterApi.updateCohort(c.id, { status: nextStatus });
      push(
        nextStatus === 'ACTIVE' ? 'Đã chuyển khóa học sang Đang đào tạo' : 'Đã chuyển khóa học sang Hoàn thành',
        '',
        'success'
      );
      detail.reload();
    } catch (ex) {
      push('Không chuyển được trạng thái khóa học', errMsg(ex), 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const file = await masterApi.exportCohortStudents(c.id);
      saveBlob(file);
    } catch (ex) {
      push('Không thể xuất CSV', errMsg(ex), 'error');
    }
  };

  const navItems: Array<{ id: string; label: string; count?: number }> = [
    { id: 'students', label: 'Học viên', count: c.students.length },
    { id: 'curriculum', label: 'Khung chương trình', count: c.curriculum_subjects.length },
    { id: 'classes', label: 'Lớp môn học', count: c.subject_classes.length },
    { id: 'instructors', label: 'Giảng viên', count: c.instructors.length },
    { id: 'schedule', label: 'Lịch học', count: c.schedule.length },
    { id: 'progress', label: 'Tiến độ', count: c.progress.length },
    { id: 'statistics', label: 'Thống kê' },
    { id: 'audit', label: 'Nhật ký', count: c.audit_logs.length },
  ];

  return (
    <div className="t-page">
      <PageHeader
        title={
          <span className="t-title-inline">
            {c.title} <Badge kind="cohort" value={c.status} />
          </span>
        }
        subtitle={`Khung: ${c.curriculum?.title || '—'}${c.curriculum_version_label || c.pinned_curriculum_version?.version_label ? ` (${c.curriculum_version_label || c.pinned_curriculum_version?.version_label})` : ''} · ${c.academic_year || ''} · ${c.semester || ''} · Sĩ số thực ${c.statistics.distinct_active_students} học viên`}
        actions={
          c.capabilities.can_manage ? (
            <>
              {c.status === 'DRAFT' && (
                <Btn
                  variant="secondary"
                  loading={busyAction}
                  disabled={!transition.canStart}
                  title={transition.startBlockedReason || 'Chuyển khóa học sang trạng thái Đang đào tạo'}
                  onClick={() => handleTransitionStatus('ACTIVE')}
                >
                  <IconCheck size={15} /> Chuyển sang Đang đào tạo
                </Btn>
              )}
              {c.status === 'ACTIVE' && (
                <Btn
                  variant="secondary"
                  loading={busyAction}
                  disabled={!transition.canComplete}
                  title={transition.completeBlockedReason || 'Chuyển khóa học sang trạng thái Hoàn thành'}
                  onClick={() => handleTransitionStatus('COMPLETED')}
                >
                  <IconCheck size={15} /> Chuyển sang Hoàn thành
                </Btn>
              )}
              <Btn onClick={() => setEditingCohort(true)}>
                Cập nhật khóa
              </Btn>
            </>
          ) : undefined
        }
      />

      <div className="t-split">
        <nav className="t-sidenav" aria-label="Mục quản lý khóa học">
          {navItems.map((s) => (
            <button key={s.id} type="button" aria-current={tab === s.id} onClick={() => setTab(s.id)}>
              {s.label}
              <span className="t-sub tabular-nums" style={{ margin: 0 }}>
                {s.count !== undefined ? s.count : ''}
              </span>
            </button>
          ))}
        </nav>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
          {tab === 'students' && (
            <Card
              title="Danh sách học viên cấp khóa học"
              actions={
                <div className="t-actions">
                  <Btn small onClick={handleExportCsv}>Xuất CSV</Btn>
                  {c.capabilities.can_manage && (
                    <Btn small variant="primary" onClick={() => setImportOpen(true)} icon={<IconPlus size={14} />}>Thêm học viên</Btn>
                  )}
                </div>
              }
            >
              <div className="m-semantic-notice" style={{ marginBottom: 16 }}>
                {c.statistics.no_double_counting_note}
              </div>
              {c.students.length === 0 ? (
                <EmptyState
                  title="Chưa có học viên nào trong khóa học"
                  text="Chọn từ danh sách học viên hoặc import mã học viên / email tại đây — các Lớp môn học trực thuộc sẽ tự động dùng chung danh sách này."
                  action={
                    c.capabilities.can_manage ? (
                      <Btn variant="primary" onClick={() => setImportOpen(true)} icon={<IconPlus size={16} />}>Thêm học viên</Btn>
                    ) : undefined
                  }
                />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table t-sub-compact">
                    <thead>
                      <tr>
                        <th>Học viên</th>
                        <th>Trạng thái</th>
                        <th className="t-num-col">Chuyên cần</th>
                        <th>Tiến độ tổng</th>
                        <th>Ngày vào</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.students.map((s) => (
                        <tr key={s.student_id}>
                          <td style={{ minWidth: 190 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span className="t-code-plain tabular-nums">{s.code}</span>
                              <strong className="t-nowrap">{s.full_name}</strong>
                            </div>
                            <div className="t-sub t-nowrap" style={{ margin: '2px 0 0' }}>{s.email}</div>
                          </td>
                          <td><Badge kind="cohortStudent" value={s.status} /></td>
                          <td className="t-num-col tabular-nums">{s.attendance_rate !== null ? `${s.attendance_rate}%` : '—'}</td>
                          <td style={{ minWidth: 112 }}><ProgressMeter value={s.completed_lessons} total={Math.max(1, s.total_lessons)} /></td>
                          <td className="tabular-nums t-nowrap">{fmtDate(s.enrolled_at)}</td>
                          <td className="t-actions-col">
                            {c.capabilities.can_manage && s.status === 'ACTIVE' && (
                              <div className="t-actions">
                                <Btn small onClick={() => { setTransferTarget(s); setTargetCohortId(otherCohorts[0]?.id || ''); }}>
                                  Chuyển khóa
                                </Btn>
                                <Btn small variant="ghost" onClick={() => setWithdrawTarget(s)} title="Rút khỏi khóa">
                                  Rút khỏi khóa
                                </Btn>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'curriculum' && (
            <Card
              title="Môn học thuộc Khung chương trình (Snapshot đã ghim)"
              actions={
                c.pinned_curriculum_version ? (
                  <span className="edu-code">
                    Phiên bản {c.pinned_curriculum_version.version_label}
                  </span>
                ) : (
                  <span className="t-badge t-badge--warning">Dữ liệu cũ chưa ghim snapshot</span>
                )
              }
              padded={false}
            >
              {c.curriculum_subjects.length === 0 ? (
                <div style={{ padding: 24 }}>
                  <EmptyState title="Khung chương trình chưa có môn học" />
                </div>
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table t-course-table">
                    <thead>
                      <tr>
                        <th>Giai đoạn / Học kỳ</th>
                        <th>Mã môn</th>
                        <th>Tên môn</th>
                        <th className="t-num-col">Số tiết</th>
                        <th className="t-num-col">Số giờ</th>
                        <th>Phiên bản</th>
                        <th>Trạng thái</th>
                        <th>Loại</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.curriculum_subjects.map((cs) => {
                        const stageText = cs.stage_title
                          ? (cs.stage_code ? `${cs.stage_code} · ${cs.stage_title}` : cs.stage_title)
                          : `Học kỳ ${cs.semester_order}`;
                        const verText =
                          cs.course_version_label ||
                          cs.course_version_code ||
                          (cs.course_version_number ? `v${cs.course_version_number}.0` : null) ||
                          (cs.latest_version_number ? `v${cs.latest_version_number}.0` : 'v2026.1');
                        return (
                          <tr key={cs.id}>
                            <td>
                              <strong>{stageText}</strong>
                            </td>
                            <td>
                              <span className="t-code-plain tabular-nums">{cs.course_code}</span>
                            </td>
                            <td>
                              <Link to={`/teaching/courses/${cs.course_id}`} className="t-course-table__link">
                                <strong>{cs.course_title}</strong>
                              </Link>
                            </td>
                            <td className="t-num-col tabular-nums t-nowrap">{cs.planned_periods} tiết</td>
                            <td className="t-num-col tabular-nums t-nowrap">{cs.planned_hours} giờ</td>
                            <td>
                              <span className="t-version-pill tabular-nums">{verText}</span>
                            </td>
                            <td>
                              {cs.course_status ? <Badge kind="course" value={cs.course_status} /> : '—'}
                            </td>
                            <td className="t-nowrap">{cs.is_mandatory ? 'Bắt buộc' : 'Tự chọn'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'classes' && (
            <Card
              title="Các Lớp môn học liên kết với khóa học này"
              actions={
                c.capabilities.can_manage && (
                  <Btn small variant="primary" onClick={() => setCreatingClass(true)} icon={<IconPlus size={14} />}>
                    Tạo lớp môn học
                  </Btn>
                )
              }
            >
              {c.subject_classes.length === 0 ? (
                <EmptyState
                  title="Chưa có Lớp môn học nào được tạo"
                  text="Nhấn nút '+ Tạo lớp môn học' để mở lớp môn học mới cho khóa (lớp mới luôn ở trạng thái Bản nháp và tự động đồng bộ danh sách học viên của khóa)."
                  action={
                    c.capabilities.can_manage ? (
                      <Btn variant="primary" onClick={() => setCreatingClass(true)} icon={<IconPlus size={16} />}>Tạo lớp môn học</Btn>
                    ) : undefined
                  }
                />
              ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Mã lớp</th>
                    <th>Môn học &amp; Lớp môn</th>
                    <th>Phiên bản gắn (Snapshot)</th>
                    <th className="t-nowrap">Ngày bắt đầu</th>
                    <th className="t-nowrap">Ngày kết thúc</th>
                    <th>Trạng thái</th>
                    {c.capabilities.can_manage && <th className="t-actions-col">Thao tác</th>}
                  </tr>
                </thead>
                <tbody>
                  {c.subject_classes.map((sc) => {
                    const isDraft = sc.status === 'DRAFT';
                    return (
                      <tr key={sc.id}>
                        <td><span className="t-code-plain tabular-nums">{sc.code}</span></td>
                        <td>
                          <Link to={`/teaching/classes/${sc.id}`} className="t-row-link"><strong>{sc.title}</strong></Link>
                          <div className="t-muted t-small">{sc.course_code} · GV: {sc.instructor_name}</div>
                        </td>
                        <td>
                          <span className="t-code-plain tabular-nums">{sc.pinned_version_label}</span>
                          {sc.has_newer_version && <div className="t-small t-muted">Đã có bản v{sc.latest_version_number}.0 mới hơn</div>}
                        </td>
                        <td className="tabular-nums t-nowrap">{sc.start_date ? fmtDate(sc.start_date) : '—'}</td>
                        <td className="tabular-nums t-nowrap">{sc.end_date ? fmtDate(sc.end_date) : '—'}</td>
                        <td><Badge kind="class" value={sc.status} /></td>
                        {c.capabilities.can_manage && (
                          <td className="t-actions-col">
                            <div className="t-actions" style={{ justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                className="t-icon-btn"
                                title="Sửa lớp môn học"
                                aria-label={`Sửa lớp ${sc.code}`}
                                onClick={() => setEditingClass(sc)}
                              >
                                <IconEdit size={16} />
                              </button>
                              {isDraft && (
                                <button
                                  type="button"
                                  className="t-icon-btn"
                                  title="Mở lớp (chuyển sang Đang học)"
                                  aria-label={`Mở lớp ${sc.code}`}
                                  onClick={() => setOpeningClass(sc)}
                                >
                                  <IconRocket size={16} />
                                </button>
                              )}
                              {isDraft && (
                                <button
                                  type="button"
                                  className="t-icon-btn t-icon-btn--danger"
                                  title="Xóa lớp môn học nháp"
                                  aria-label={`Xóa lớp ${sc.code}`}
                                  onClick={() => setDeletingClass(sc)}
                                >
                                  <IconTrash size={16} />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'instructors' && (
        <Card title="Đội ngũ giảng viên giảng dạy trong khóa">
          {c.instructors.length === 0 ? (
            <EmptyState title="Chưa phân công giảng viên" />
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Họ tên giảng viên</th>
                    <th>Email</th>
                    <th>Vai trò</th>
                    <th>Các lớp môn phụ trách</th>
                  </tr>
                </thead>
                <tbody>
                  {(c.instructors || []).map((ins) => {
                    const codes = Array.isArray(ins.class_codes)
                      ? ins.class_codes
                      : (ins as { class_code?: string }).class_code
                        ? [(ins as { class_code?: string }).class_code!]
                        : [];
                    return (
                      <tr key={`${ins.id}-${ins.staff_role}`}>
                        <td><strong>{ins.full_name}</strong></td>
                        <td>{ins.email}</td>
                        <td><Badge kind="staffRole" value={ins.staff_role} /></td>
                        <td>{codes.length > 0 ? codes.join(', ') : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'schedule' && (
        <Card title="Lịch học hợp nhất của toàn bộ Lớp môn học trong khóa">
          {c.schedule.length === 0 ? (
            <EmptyState title="Chưa có buổi học nào được lên lịch" />
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Thời gian</th>
                    <th>Lớp môn học</th>
                    <th>Buổi học</th>
                    <th>Hình thức</th>
                    <th>Phòng / Link</th>
                    <th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {c.schedule.map((ses) => (
                    <tr key={ses.id}>
                      <td className="tabular-nums">{fmtDateTime(ses.start_at)}</td>
                      <td><Link to={`/teaching/classes/${ses.class_id}`} className="t-row-link"><span className="t-code-plain tabular-nums">{ses.class_code}</span></Link></td>
                      <td>{ses.title}</td>
                      <td><Badge kind="delivery" value={ses.delivery_mode} /></td>
                      <td>{ses.room_or_link || '—'}</td>
                      <td><Badge kind="sessionStatus" value={ses.session_status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'progress' && (
        <Card title="Tiến độ học tập từng học viên trên toàn Khóa">
          {c.progress.length === 0 ? (
            <EmptyState title="Chưa có học viên đang theo học" />
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Mã HV</th>
                    <th>Học viên</th>
                    <th>Bài đã hoàn thành</th>
                    <th>Tỷ lệ hoàn thành</th>
                    <th>Chuyên cần</th>
                  </tr>
                </thead>
                <tbody>
                  {c.progress.map((p) => (
                    <tr key={p.student_id}>
                      <td><span className="t-code-plain tabular-nums">{p.code}</span></td>
                      <td><strong className="t-nowrap">{p.full_name}</strong></td>
                      <td className="tabular-nums">{p.completed_lessons}/{p.total_lessons}</td>
                      <td><ProgressMeter value={p.completion_pct} /></td>
                      <td className="tabular-nums">{p.attendance_rate !== null ? `${p.attendance_rate}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'statistics' && (
        <div className="t-stats">
          <StatCard label="Sĩ số thực tế" value={c.statistics.distinct_active_students} hint="Không đếm trùng giữa các lớp môn" tone="success" />
          <StatCard label="Đã đồng bộ xuống lớp môn" value={c.statistics.distinct_synced_to_classes} />
          <StatCard label="Học bù / Bổ sung riêng" value={c.statistics.distinct_extra_subject_students} tone="warning" />
          <StatCard label="Lớp môn học trực thuộc" value={c.statistics.subject_classes_count} />
          <StatCard label="Hoàn thành trung bình" value={`${c.statistics.avg_completion_pct}%`} />
          <StatCard label="Đã chuyển / rút" value={`${c.statistics.transferred_count} chuyển · ${c.statistics.withdrawn_count} rút`} />
        </div>
      )}

          {tab === 'audit' && (
            <Card title="Nhật ký vận hành khóa học">
              {c.audit_logs.length === 0 ? (
                <EmptyState title="Chưa có nhật ký thao tác" />
              ) : (
                <ul className="t-list">
                  {c.audit_logs.map((l) => (
                    <li key={l.id} className="t-list-item">
                      <div>
                        <strong>{l.action}</strong>
                        <div className="t-muted t-small">{l.actor_name} · {fmtDateTime(l.created_at)}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      </div>

      {importOpen && (
        <AddCohortStudentsModal
          cohort={c}
          onClose={() => setImportOpen(false)}
          onAdded={() => {
            setImportOpen(false);
            detail.reload();
          }}
        />
      )}

      {creatingClass && (
        <CreateCohortClassModal
          cohort={c}
          onClose={() => setCreatingClass(false)}
          onCreated={() => {
            setCreatingClass(false);
            detail.reload();
          }}
        />
      )}

      {withdrawTarget && (
        <Modal
          title={`Rút học viên ${withdrawTarget.full_name} khỏi khóa`}
          onClose={() => setWithdrawTarget(null)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setWithdrawTarget(null)} disabled={busyAction}>Hủy</Btn>
              <Btn
                variant="danger"
                loading={busyAction}
                onClick={async () => {
                  setBusyAction(true);
                  try {
                    await masterApi.withdrawCohortStudent(c.id, withdrawTarget.student_id, withdrawReason);
                    push('Đã rút học viên khỏi khóa', 'Các lớp môn học trực thuộc khóa đã tự động cập nhật.', 'info');
                    setWithdrawTarget(null);
                    setWithdrawReason('');
                    detail.reload();
                  } catch (ex) {
                    push('Thao tác thất bại', errMsg(ex), 'error');
                  } finally {
                    setBusyAction(false);
                  }
                }}
              >
                Xác nhận rút học viên
              </Btn>
            </>
          }
        >
          <p>Các lớp môn học dùng chung danh sách từ khóa sẽ tự động chuyển trạng thái học viên sang Rút khỏi lớp (không xóa lịch sử điểm danh hay tiến độ cũ). Ghi danh học bù/bổ sung riêng vẫn được giữ nguyên.</p>
          <Field label="Lý do rút khỏi khóa" wide>
            <input className="t-input" value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} maxLength={300} />
          </Field>
        </Modal>
      )}

      {transferTarget && (
        <Modal
          title={`Chuyển ${transferTarget.full_name} sang khóa học khác`}
          onClose={() => setTransferTarget(null)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setTransferTarget(null)} disabled={busyAction}>Hủy</Btn>
              <Btn
                variant="primary"
                loading={busyAction}
                disabled={!targetCohortId}
                onClick={async () => {
                  setBusyAction(true);
                  try {
                    await masterApi.transferCohortStudent(c.id, transferTarget.student_id, targetCohortId, transferReason);
                    push('Đã chuyển khóa học', '', 'success');
                    setTransferTarget(null);
                    setTransferReason('');
                    detail.reload();
                  } catch (ex) {
                    push('Chuyển khóa thất bại', errMsg(ex), 'error');
                  } finally {
                    setBusyAction(false);
                  }
                }}
              >
                Xác nhận chuyển khóa
              </Btn>
            </>
          }
        >
          {otherCohorts.length === 0 ? (
            <EmptyState title="Không có khóa học đích khác" text="Vui lòng tạo ít nhất một khóa học khác trước khi chuyển." />
          ) : (
            <div className="t-form-grid">
              <Field label="Chọn khóa học đích" required wide>
                <UiSelect className="t-input" value={targetCohortId} onChange={(e) => setTargetCohortId(e.target.value)}>
                  {otherCohorts.map((o) => (
                    <option key={o.id} value={o.id}>[{o.code}] {o.title}</option>
                  ))}
                </UiSelect>
              </Field>
              <Field label="Lý do chuyển khóa" wide>
                <input className="t-input" value={transferReason} onChange={(e) => setTransferReason(e.target.value)} maxLength={300} />
              </Field>
            </div>
          )}
        </Modal>
      )}

      {editingCohort && (
        <EditCohortModal
          cohort={c}
          onClose={() => setEditingCohort(false)}
          onSaved={() => {
            setEditingCohort(false);
            detail.reload();
          }}
        />
      )}

      {editingClass && (
        <EditCohortSubjectClassModal
          cohort={c}
          subjectClass={editingClass}
          onClose={() => setEditingClass(null)}
          onSaved={() => {
            setEditingClass(null);
            detail.reload();
          }}
        />
      )}

      {openingClass && (
        <ConfirmDialog
          title={`Mở lớp môn học ${openingClass.code}?`}
          message={`Lớp "${openingClass.title}" sẽ chuyển từ trạng thái Nháp sang Đang học và đồng bộ danh sách học viên của khóa ${c.code}.`}
          confirmLabel="Mở lớp"
          onCancel={() => setOpeningClass(null)}
          onConfirm={async () => {
            try {
              await teachingApi.updateClass(openingClass.id, { status: 'ACTIVE' });
              push('Đã mở lớp môn học', openingClass.title, 'success');
              setOpeningClass(null);
              detail.reload();
            } catch (ex) {
              push('Không thể mở lớp môn học', errMsg(ex), 'error');
            }
          }}
        />
      )}

      {deletingClass && (
        <ConfirmDialog
          title={`Xóa lớp môn học nháp ${deletingClass.code}?`}
          message={`Lớp "${deletingClass.title}" đang ở trạng thái Nháp sẽ bị xóa vĩnh viễn khỏi khóa học. Thao tác này không thể hoàn tác.`}
          confirmLabel="Xóa lớp"
          danger
          onCancel={() => setDeletingClass(null)}
          onConfirm={async () => {
            try {
              await teachingApi.deleteClass(deletingClass.id);
              push('Đã xóa lớp môn học nháp', deletingClass.title, 'success');
              setDeletingClass(null);
              detail.reload();
            } catch (ex) {
              push('Không thể xóa lớp môn học', errMsg(ex), 'error');
            }
          }}
        />
      )}
    </div>
  );
};

const AddCohortStudentsModal: React.FC<{
  cohort: CohortDetail;
  onClose: () => void;
  onAdded: () => void;
}> = ({ cohort, onClose, onAdded }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const [mode, setMode] = useState<'list' | 'import'>('list');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [importText, setImportText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const studentsReq = useAsync(() => teachingApi.users('STUDENT'), []);

  const activeStudentIds = useMemo(
    () => new Set(cohort.students.filter((s) => s.status === 'ACTIVE').map((s) => s.student_id)),
    [cohort.students]
  );

  const studentOptions = useMemo<SelectOption[]>(() => {
    const rows = studentsReq.data?.items || [];
    return rows
      .filter((u) => !activeStudentIds.has(u.id))
      .map((u) => ({
        value: u.id,
        code: u.code,
        label: `${u.full_name} (${u.email})`,
      }));
  }, [studentsReq.data?.items, activeStudentIds]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (mode === 'list') {
      if (selectedIds.length === 0) {
        setErr('Vui lòng chọn ít nhất 1 học viên từ danh sách.');
        return;
      }
      setBusy(true);
      try {
        const res = await masterApi.addCohortStudents(cohort.id, selectedIds, true);
        push(
          'Đã thêm học viên vào khóa học',
          `Thêm ${res.added.length}, kích hoạt lại ${res.reactivated.length}, đã có ${res.already_enrolled.length}.`,
          'success'
        );
        onAdded();
      } catch (ex) {
        setErr(errMsg(ex));
        push('Không thêm được học viên', errMsg(ex), 'error');
        setBusy(false);
      }
      return;
    }

    if (!importText.trim()) {
      setErr('Vui lòng nhập ít nhất 1 mã học viên hoặc email.');
      return;
    }
    setBusy(true);
    try {
      const res = await masterApi.importCohortStudents(cohort.id, importText, true);
      push(
        'Đã nhập danh sách học viên vào khóa',
        `Thêm ${res.added.length}, kích hoạt lại ${res.reactivated.length}, đã có ${res.already_enrolled.length}, không tìm thấy ${res.not_found.length}.`,
        'success'
      );
      onAdded();
    } catch (ex) {
      setErr(errMsg(ex));
      push('Lỗi nhập danh sách', errMsg(ex), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Thêm học viên vào khóa học"
      onClose={onClose}
      width={600}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn
            variant="primary"
            type="submit"
            form="cohort-add-students-form"
            loading={busy}
            disabled={mode === 'list' ? selectedIds.length === 0 : !importText.trim()}
          >
            {mode === 'list' && selectedIds.length > 0 ? `Thêm ${selectedIds.length} học viên` : 'Thêm vào khóa'}
          </Btn>
        </>
      }
    >
      <form id="cohort-add-students-form" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="m-semantic-notice">
          Học viên được thêm vào đây sẽ tự động cập nhật dùng chung cho tất cả Lớp môn học trực thuộc khóa <strong>{cohort.code}</strong>.
        </div>

        <Tabs
          active={mode}
          onChange={(id) => {
            setMode(id as 'list' | 'import');
            setErr(null);
          }}
          tabs={[
            { id: 'list', label: 'Chọn từ danh sách học viên', badge: selectedIds.length || undefined },
            { id: 'import', label: 'Nhập mã / email hàng loạt' },
          ]}
        />

        {mode === 'list' ? (
          studentsReq.loading && !studentsReq.data ? (
            <Loading rows={2} />
          ) : (
            <Field
              label="Danh sách học viên trong hệ thống"
              required
              asDiv
              hint={
                studentOptions.length > 0
                  ? `Còn ${studentOptions.length} học viên chưa tham gia khóa học này. Có thể tìm theo mã HV, họ tên hoặc email.`
                  : 'Tất cả học viên trong phạm vi đều đã tham gia khóa học này.'
              }
            >
              <MultiSearchSelect
                values={selectedIds}
                onChange={setSelectedIds}
                options={studentOptions}
                placeholder="Chọn học viên từ danh sách..."
                searchPlaceholder="Tìm theo mã HV, họ tên hoặc email..."
                emptyText="Không có học viên phù hợp"
                ariaLabel="Chọn học viên từ danh sách"
              />
            </Field>
          )
        ) : (
          <Field label="Danh sách mã học viên hoặc email (cách nhau bởi xuống dòng hoặc dấu phẩy)" required>
            <textarea
              className="t-input"
              rows={6}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'HV001\nHV002\nstudent3@example.com'}
              required
            />
          </Field>
        )}

        {err && <p className="t-field__error" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};

const CreateCohortClassModal: React.FC<{
  cohort: CohortDetail;
  onClose: () => void;
  onCreated: () => void;
}> = ({ cohort, onClose, onCreated }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const instructorsReq = useAsync(() => teachingApi.users('INSTRUCTOR'), []);

  const firstSubject = cohort.curriculum_subjects[0] || null;
  const [courseId, setCourseId] = useState(firstSubject?.course_id || '');
  const [code, setCode] = useState(firstSubject ? `${cohort.code}-${firstSubject.course_code}` : `${cohort.code}-L1`);
  const [title, setTitle] = useState(firstSubject ? `${firstSubject.course_title} — ${cohort.code}` : '');
  const [instructorId, setInstructorId] = useState(firstSubject?.instructor_id || '');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(cohort.delivery_mode || 'HYBRID');
  const [startDate, setStartDate] = useState(cohort.start_date || '');
  const [endDate, setEndDate] = useState(cohort.end_date || '');
  const [maxStudents, setMaxStudents] = useState(cohort.max_students ? String(cohort.max_students) : '');
  const [room, setRoom] = useState('');
  const [scheduleText, setScheduleText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const subjectOptions = useMemo<SelectOption[]>(
    () =>
      cohort.curriculum_subjects.map((cs) => {
        const stageText = cs.stage_title
          ? (cs.stage_code ? `${cs.stage_code} · ${cs.stage_title}` : cs.stage_title)
          : `HK ${cs.semester_order}`;
        return {
          value: cs.course_id,
          code: cs.course_code,
          label: `${cs.course_title} (${stageText})`,
        };
      }),
    [cohort.curriculum_subjects]
  );

  const instructorOptions = useMemo<SelectOption[]>(
    () =>
      (instructorsReq.data?.items || []).map((ins) => ({
        value: ins.id,
        code: ins.code,
        label: `${ins.full_name} (${ins.email})`,
      })),
    [instructorsReq.data?.items]
  );

  const selectedSubject = cohort.curriculum_subjects.find((s) => s.course_id === courseId) || null;
  const resolvedInstructorId = instructorId || instructorOptions[0]?.value || '';

  const handleSelectCourse = (nextCourseId: string) => {
    setCourseId(nextCourseId);
    const sub = cohort.curriculum_subjects.find((s) => s.course_id === nextCourseId);
    if (sub) {
      setCode(`${cohort.code}-${sub.course_code}`);
      setTitle(`${sub.course_title} — ${cohort.code}`);
      if (sub.instructor_id) setInstructorId(sub.instructor_id);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId) {
      setErr('Vui lòng chọn môn học trong khung chương trình.');
      return;
    }
    if (!resolvedInstructorId) {
      setErr('Vui lòng chọn giảng viên phụ trách.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await teachingApi.createClass({
        course_id: courseId,
        course_version_id: selectedSubject?.course_version_id || undefined,
        class_origin: 'COHORT_LINKED',
        cohort_id: cohort.id,
        code: code.trim().toUpperCase(),
        title: title.trim(),
        instructor_id: resolvedInstructorId,
        delivery_mode: deliveryMode,
        start_date: startDate || null,
        end_date: endDate || null,
        max_students: maxStudents.trim() ? Number(maxStudents) : null,
        room: room.trim(),
        schedule_text: scheduleText.trim(),
        status: 'DRAFT',
      });
      push('Đã tạo lớp môn học (Bản nháp)', title.trim(), 'success');
      onCreated();
    } catch (ex) {
      setErr(errMsg(ex));
      push('Không thể tạo lớp môn học', errMsg(ex), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Tạo lớp môn học — ${cohort.code}`}
      onClose={onClose}
      width={620}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn
            variant="primary"
            type="submit"
            form="cohort-create-class-form"
            loading={busy}
            disabled={cohort.curriculum_subjects.length === 0}
          >
            Tạo lớp môn học
          </Btn>
        </>
      }
    >
      {cohort.curriculum_subjects.length === 0 ? (
        <EmptyState
          title="Khung chương trình chưa có môn học"
          text="Cần có ít nhất 1 môn học trong khung chương trình trước khi tạo lớp môn học cho khóa."
        />
      ) : (
        <form id="cohort-create-class-form" className="t-form-grid" onSubmit={submit}>
          <Field label="Môn học thuộc khung chương trình" required wide asDiv>
            <SearchableSelect
              value={courseId}
              onChange={handleSelectCourse}
              options={subjectOptions}
              placeholder="Chọn môn học..."
              searchPlaceholder="Tìm theo mã hoặc tên môn..."
              ariaLabel="Môn học thuộc khung chương trình"
            />
          </Field>
          <Field label="Mã lớp môn học" required>
            <input
              className="t-input"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              maxLength={40}
              placeholder="VD: K26-TOAN5-A"
            />
          </Field>
          <Field label="Hình thức đào tạo" asDiv>
            <SearchableSelect
              value={deliveryMode}
              onChange={(val) => setDeliveryMode(val as DeliveryMode)}
              options={DELIVERY_MODE_OPTIONS}
              searchable={false}
              ariaLabel="Hình thức đào tạo"
            />
          </Field>
          <Field label="Tên lớp môn học" required wide>
            <input
              className="t-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={200}
            />
          </Field>
          <Field label="Giảng viên phụ trách" required wide asDiv>
            {instructorsReq.loading && !instructorsReq.data ? (
              <Loading rows={1} />
            ) : (
              <SearchableSelect
                value={resolvedInstructorId}
                onChange={setInstructorId}
                options={instructorOptions}
                placeholder="Chọn giảng viên..."
                searchPlaceholder="Tìm theo mã, họ tên hoặc email..."
                emptyText="Chưa có giảng viên khả dụng"
                ariaLabel="Giảng viên phụ trách"
              />
            )}
          </Field>
          <Field label="Ngày bắt đầu">
            <input type="date" className="t-input tabular-nums" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="Ngày kết thúc">
            <input type="date" className="t-input tabular-nums" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
          <Field label="Sĩ số tối đa">
            <input type="number" min={1} max={1000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="VD: 35" />
          </Field>
          <Field label="Phòng học / Link">
            <input className="t-input" value={room} onChange={(e) => setRoom(e.target.value)} placeholder="VD: P.302 hoặc Google Meet" />
          </Field>
          <Field label="Lịch học dự kiến" wide>
            <input className="t-input" value={scheduleText} onChange={(e) => setScheduleText(e.target.value)} placeholder="VD: Thứ 2 - 4 - 6 (18:30 - 20:30)" />
          </Field>
          <Field
            label="Trạng thái ban đầu"
            wide
            asDiv
            hint="Lớp môn học tạo mới luôn ở trạng thái Bản nháp và tự động đồng bộ danh sách học viên của khóa."
          >
            <div style={{ display: 'flex', alignItems: 'center', minHeight: 44 }}>
              <Badge kind="class" value="DRAFT" />
            </div>
          </Field>
          {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
        </form>
      )}
    </Modal>
  );
};

const EditCohortSubjectClassModal: React.FC<{
  cohort: CohortDetail;
  subjectClass: CohortDetail['subject_classes'][number];
  onClose: () => void;
  onSaved: () => void;
}> = ({ cohort, subjectClass, onClose, onSaved }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });
  const instructorsReq = useAsync(() => teachingApi.users('INSTRUCTOR'), []);

  const [code, setCode] = useState(subjectClass.code || '');
  const [title, setTitle] = useState(subjectClass.title || '');
  const [instructorId, setInstructorId] = useState(subjectClass.instructor_id || '');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(subjectClass.delivery_mode || cohort.delivery_mode || 'HYBRID');
  const [startDate, setStartDate] = useState(subjectClass.start_date || '');
  const [endDate, setEndDate] = useState(subjectClass.end_date || '');
  const [maxStudents, setMaxStudents] = useState(subjectClass.max_students ? String(subjectClass.max_students) : '');
  const [room, setRoom] = useState(subjectClass.room || '');
  const [scheduleText, setScheduleText] = useState(subjectClass.schedule_text || '');
  const [status, setStatus] = useState<ClassStatus>(subjectClass.status || 'DRAFT');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const instructorOptions = useMemo<SelectOption[]>(
    () =>
      (instructorsReq.data?.items || []).map((ins) => ({
        value: ins.id,
        code: ins.code,
        label: `${ins.full_name} (${ins.email})`,
      })),
    [instructorsReq.data?.items]
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await teachingApi.updateClass(subjectClass.id, {
        code: code.trim().toUpperCase(),
        title: title.trim(),
        ...(instructorId ? { instructor_id: instructorId } : {}),
        delivery_mode: deliveryMode,
        start_date: startDate || null,
        end_date: endDate || null,
        max_students: maxStudents.trim() ? Number(maxStudents) : null,
        room: room.trim(),
        schedule_text: scheduleText.trim(),
        status,
      });
      push('Đã cập nhật lớp môn học', title.trim(), 'success');
      onSaved();
    } catch (ex) {
      setErr(errMsg(ex));
      push('Không thể cập nhật lớp môn học', errMsg(ex), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Chỉnh sửa lớp môn học — ${subjectClass.code}`}
      onClose={onClose}
      width={620}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="cohort-edit-class-form" loading={busy}>
            Lưu thay đổi
          </Btn>
        </>
      }
    >
      <form id="cohort-edit-class-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Mã lớp môn học" required>
          <input
            className="t-input"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            maxLength={40}
          />
        </Field>
        <Field label="Hình thức đào tạo" asDiv>
          <SearchableSelect
            value={deliveryMode}
            onChange={(val) => setDeliveryMode(val as DeliveryMode)}
            options={DELIVERY_MODE_OPTIONS}
            searchable={false}
            ariaLabel="Hình thức đào tạo"
          />
        </Field>
        <Field label="Tên lớp môn học" required wide>
          <input
            className="t-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={200}
          />
        </Field>
        <Field label="Giảng viên phụ trách" wide asDiv>
          {instructorsReq.loading && !instructorsReq.data ? (
            <Loading rows={1} />
          ) : (
            <SearchableSelect
              value={instructorId}
              onChange={setInstructorId}
              options={instructorOptions}
              placeholder={subjectClass.instructor_name || 'Chọn giảng viên...'}
              searchPlaceholder="Tìm theo mã, họ tên hoặc email..."
              emptyText="Chưa có giảng viên khả dụng"
              ariaLabel="Giảng viên phụ trách"
            />
          )}
        </Field>
        <Field label="Ngày bắt đầu">
          <input type="date" className="t-input tabular-nums" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Ngày kết thúc">
          <input type="date" className="t-input tabular-nums" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        <Field label="Sĩ số tối đa">
          <input type="number" min={1} max={1000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="VD: 35" />
        </Field>
        <Field label="Phòng học / Link">
          <input className="t-input" value={room} onChange={(e) => setRoom(e.target.value)} placeholder="VD: P.302 hoặc Google Meet" />
        </Field>
        <Field label="Lịch học dự kiến" wide>
          <input className="t-input" value={scheduleText} onChange={(e) => setScheduleText(e.target.value)} placeholder="VD: Thứ 2 - 4 - 6 (18:30 - 20:30)" />
        </Field>
        <Field
          label="Trạng thái lớp môn học"
          wide
          asDiv
          hint="Chuyển sang trạng thái Đang học để kích hoạt điểm danh, giao bài tập, bài kiểm tra và điều hành giảng dạy."
        >
          <SearchableSelect
            value={status}
            onChange={(val) => setStatus(val as ClassStatus)}
            options={CLASS_STATUS_OPTIONS}
            searchable={false}
            ariaLabel="Trạng thái lớp môn học"
          />
        </Field>
        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};
