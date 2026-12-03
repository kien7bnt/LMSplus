/**
 * Quản lý Tổ chức Khoa / Bộ môn & Không gian xử lý học thuật cấp Bộ môn (Trưởng bộ môn / Quản trị).
 */
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DepartmentItem, ManagedUserItem, masterApi, teachingApi } from '../api';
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
  SearchInput,
  StatCard,
  Tone,
  errMsg,
  useAsync,
  useToast,
} from '../ui';
import { SearchableSelect, SelectOption } from '../components/SearchableSelect';

type DepartmentOrgType = DepartmentItem['org_type'];

const ORG_TYPE_LABELS: Record<DepartmentOrgType, string> = {
  ORGANIZATION: 'Đơn vị chủ quản',
  FACULTY: 'Khoa chuyên môn',
  DEPARTMENT: 'Bộ môn / Tổ chuyên môn',
  CENTER: 'Trung tâm đào tạo',
};

const ORG_TYPE_OPTIONS: SelectOption[] = [
  { value: 'ORGANIZATION', label: 'Đơn vị chủ quản' },
  { value: 'FACULTY', label: 'Khoa chuyên môn' },
  { value: 'DEPARTMENT', label: 'Bộ môn / Tổ chuyên môn' },
  { value: 'CENTER', label: 'Trung tâm đào tạo' },
];

const ORG_TYPE_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'Tất cả loại hình' },
  ...ORG_TYPE_OPTIONS,
];

const STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'active', label: 'Hoạt động' },
  { value: 'inactive', label: 'Không hoạt động' },
];

const STATUS_FORM_OPTIONS: SelectOption[] = [
  { value: 'active', label: 'Hoạt động' },
  { value: 'inactive', label: 'Không hoạt động' },
];

const IconEye: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const IconEdit: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

const IconLock: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);

const IconUnlock: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 9.9-1" />
  </svg>
);

const RELATION_LABELS: Record<'OWNER' | 'CO_TEACHING' | 'CONSUMER', string> = {
  OWNER: 'Chủ quản môn học',
  CO_TEACHING: 'Phối hợp giảng dạy',
  CONSUMER: 'Đơn vị sử dụng',
};

const PERSONNEL_ROLES = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'ACADEMIC_STAFF',
  'HEAD_OF_DEPARTMENT',
  'INSTRUCTOR',
  'TEACHING_ASSISTANT',
  'ASSISTANT',
  'CONTENT_ADMIN',
  'FINANCE',
  'AUDITOR',
]);

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Quản trị tối cao',
  ADMIN: 'Quản trị hệ thống',
  ACADEMIC_STAFF: 'Phòng Đào tạo',
  HEAD_OF_DEPARTMENT: 'Trưởng đơn vị',
  INSTRUCTOR: 'Giảng viên',
  TEACHING_ASSISTANT: 'Trợ giảng',
  ASSISTANT: 'Trợ giảng',
  CONTENT_ADMIN: 'Quản trị học liệu',
  FINANCE: 'Tài chính',
  AUDITOR: 'Thanh tra / Kiểm định',
  STUDENT: 'Học viên',
};

export const DepartmentsPage: React.FC = () => {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'inactive'>('');
  const [orgTypeFilter, setOrgTypeFilter] = useState<'' | DepartmentOrgType>('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [modalDept, setModalDept] = useState<null | 'new' | DepartmentItem>(null);
  const [deleteTarget, setDeleteTarget] = useState<DepartmentItem | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [orgType, setOrgType] = useState<DepartmentOrgType>('DEPARTMENT');
  const [headUserId, setHeadUserId] = useState<string>('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignType, setAssignType] = useState<'PRIMARY' | 'CONCURRENT'>('CONCURRENT');
  const [assignPosition, setAssignPosition] = useState('Giảng viên kiêm nhiệm');
  const [assignFrom, setAssignFrom] = useState('');
  const [assignTo, setAssignTo] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignErr, setAssignErr] = useState<string | null>(null);
  const [revokeMember, setRevokeMember] = useState<{ membershipId: string; fullName: string } | null>(null);

  const meReq = useAsync(() => teachingApi.me(), []);
  const dataReq = useAsync(async () => {
    const deptRes = await teachingApi.listDepartments({ active_only: 0 });
    let users: ManagedUserItem[] = [];
    let roleLabels: Record<string, string> = {};
    try {
      const roles = meReq.data?.user?.roles || [];
      if (roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'ACADEMIC_STAFF'].includes(r))) {
        const u = await teachingApi.listUsers({ include_inactive: 0 });
        users = u.items || [];
        roleLabels = u.role_labels || {};
      }
    } catch {
      users = [];
    }
    return { departments: deptRes.items || [], capabilities: deptRes.capabilities, summary: deptRes.summary, users, roleLabels };
  }, [meReq.data?.user?.id]);

  const roles = meReq.data?.user?.roles || [];
  const canManage = Boolean(dataReq.data?.capabilities?.can_manage) || roles.some((r) => r === 'ADMIN' || r === 'SUPER_ADMIN');
  const canApproveAcademic = roles.some((r) => ['ADMIN', 'SUPER_ADMIN', 'HEAD_OF_DEPARTMENT', 'ACADEMIC_STAFF'].includes(r));

  const departments = dataReq.data?.departments || [];
  const activeId = selectedId || meReq.data?.user?.department_id || departments[0]?.id || '';
  const summaryReq = useAsync(
    () => (activeId ? teachingApi.getDepartmentSummary(activeId) : Promise.resolve(null)),
    [activeId]
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return departments.filter((d) => {
      if (statusFilter === 'active' && !d.is_active) return false;
      if (statusFilter === 'inactive' && d.is_active) return false;
      if (orgTypeFilter && d.org_type !== orgTypeFilter) return false;
      if (!needle) return true;
      return (
        d.code.toLowerCase().includes(needle) ||
        d.name.toLowerCase().includes(needle) ||
        (d.head_user_name || '').toLowerCase().includes(needle)
      );
    });
  }, [departments, q, statusFilter, orgTypeFilter]);

  const isPersonnel = (u: { roles?: string[] }) =>
    (u.roles || []).some((r) => PERSONNEL_ROLES.has(String(r || '').trim().toUpperCase()));

  const staffCandidates = useMemo(
    () => (dataReq.data?.users || []).filter(isPersonnel),
    [dataReq.data]
  );

  const headCandidates = useMemo(() => {
    const list = dataReq.data?.users || [];
    return list.filter((u) =>
      u.roles.some((r) => ['HEAD_OF_DEPARTMENT', 'INSTRUCTOR', 'ACADEMIC_STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(r))
    );
  }, [dataReq.data]);

  const headOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Chưa bổ nhiệm' },
      ...headCandidates.map((u) => ({
        value: u.id,
        code: u.code,
        label: u.full_name,
      })),
    ],
    [headCandidates]
  );

  const openAssignModal = () => {
    const existingIds = new Set((summaryReq.data?.members || []).map((m) => m.id));
    const firstAvailable = staffCandidates.find((u) => !existingIds.has(u.id)) || staffCandidates[0];
    setAssignUserId(firstAvailable?.id || '');
    setAssignType('CONCURRENT');
    setAssignPosition('Giảng viên kiêm nhiệm');
    setAssignFrom('');
    setAssignTo('');
    setAssignErr(null);
    setAssignOpen(true);
  };

  const submitAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId || !assignUserId) return;
    setAssignBusy(true);
    setAssignErr(null);
    try {
      await teachingApi.assignDepartmentMembership(activeId, {
        user_id: assignUserId,
        membership_type: assignType,
        position_title: assignPosition.trim() || (assignType === 'PRIMARY' ? 'Thành viên cơ hữu' : 'Kiêm nhiệm chuyên môn'),
        effective_from: assignFrom || null,
        effective_to: assignTo || null,
      });
      toast({ tone: 'success', title: 'Đã cập nhật phân công nhân sự đơn vị' });
      setAssignOpen(false);
      dataReq.reload();
      summaryReq.reload();
    } catch (ex) {
      setAssignErr(errMsg(ex));
    } finally {
      setAssignBusy(false);
    }
  };

  const openCreate = () => {
    setCode('');
    setName('');
    setOrgType('DEPARTMENT');
    setHeadUserId('');
    setDescription('');
    setIsActive(true);
    setFormErr(null);
    setModalDept('new');
  };

  const openEdit = (d: DepartmentItem) => {
    setCode(d.code);
    setName(d.name);
    setOrgType(d.org_type);
    setHeadUserId(d.head_user_id || '');
    setDescription(d.description || '');
    setIsActive(Boolean(d.is_active));
    setFormErr(null);
    setModalDept(d);
  };

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedCode = code.trim().toUpperCase();
    if (!normalizedCode) {
      setFormErr('Vui lòng nhập mã đơn vị.');
      return;
    }
    const editingId = modalDept && modalDept !== 'new' ? modalDept.id : null;
    const isDupCode = departments.some(
      (d) => d.id !== editingId && d.code.trim().toUpperCase() === normalizedCode
    );
    if (isDupCode) {
      setFormErr(`Mã đơn vị "${normalizedCode}" đã tồn tại. Vui lòng nhập mã khác.`);
      return;
    }
    setBusy(true);
    setFormErr(null);
    try {
      if (modalDept === 'new') {
        const created = await teachingApi.createDepartment({
          code: normalizedCode,
          name: name.trim(),
          org_type: orgType,
          parent_id: null,
          head_user_id: headUserId || null,
          description: description.trim(),
          is_active: isActive,
        });
        toast({ tone: 'success', title: `Đã tạo đơn vị "${created.name}"` });
        setSelectedId(created.id);
      } else if (modalDept) {
        await teachingApi.updateDepartment(modalDept.id, {
          code: normalizedCode,
          name: name.trim(),
          org_type: orgType,
          parent_id: null,
          head_user_id: headUserId || null,
          description: description.trim(),
          is_active: isActive,
        });
        toast({ tone: 'success', title: `Đã cập nhật đơn vị "${name.trim()}"` });
      }
      setModalDept(null);
      dataReq.reload();
      summaryReq.reload();
    } catch (ex) {
      setFormErr(errMsg(ex));
    } finally {
      setBusy(false);
    }
  };

  const approveCourse = async (courseId: string, title: string) => {
    try {
      await masterApi.transitionCourseLifecycle(courseId, { action: 'APPROVE_PUBLISH', note: 'Phê duyệt từ bảng điều hành Bộ môn' });
      toast({ tone: 'success', title: `Đã duyệt ban hành môn học "${title}"` });
      summaryReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể duyệt môn học', detail: errMsg(ex) });
    }
  };

  const approveCurriculum = async (currId: string, title: string) => {
    try {
      await masterApi.transitionCurriculumLifecycle(currId, { action: 'APPROVE_PUBLISH', note: 'Phê duyệt từ bảng điều hành Bộ môn' });
      toast({ tone: 'success', title: `Đã duyệt ban hành khung chương trình "${title}"` });
      summaryReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể duyệt khung chương trình', detail: errMsg(ex) });
    }
  };

  if (dataReq.loading) return <div className="t-page"><Loading rows={6} /></div>;
  if (dataReq.error) return <div className="t-page"><ErrorState error={dataReq.error} onRetry={dataReq.reload} /></div>;

  return (
    <div className="t-page">
      <PageHeader
        title="Đơn vị"
        actions={
          canManage ? (
            <Btn variant="primary" onClick={openCreate}>
              + Thêm Đơn vị
            </Btn>
          ) : undefined
        }
      />

      {/* <div className="t-stats">
        <StatCard label="Tổng đơn vị hiển thị" value={departments.length} />
        <StatCard label="Đã bổ nhiệm Trưởng ĐV" value={departments.filter((d) => Boolean(d.head_user_id)).length} />
        <StatCard
          label="Môn học trực thuộc"
          value={departments.reduce((sum, d) => sum + Number(d.courses_count || 0), 0)}
        />
        <StatCard
          label="Cán bộ & Giáo viên"
          value={
            dataReq.data?.summary?.total_unique_staff ??
            departments.reduce((sum, d) => sum + Number(d.members_count || 0), 0)
          }
        />
      </div> */}

      <div className="t-curriculum-toolbar">
        <SearchInput
          value={q}
          onChange={setQ}
          placeholder="Tìm theo mã, tên đơn vị hoặc trưởng đơn vị..."
          label="Tìm kiếm đơn vị"
        />
        <SearchableSelect
          value={statusFilter}
          onChange={(val) => setStatusFilter(val as '' | 'active' | 'inactive')}
          options={STATUS_FILTER_OPTIONS}
          searchable={false}
          placeholder="Trạng thái"
          ariaLabel="Lọc theo trạng thái đơn vị"
        />
        <SearchableSelect
          value={orgTypeFilter}
          onChange={(val) => setOrgTypeFilter(val as '' | DepartmentOrgType)}
          options={ORG_TYPE_FILTER_OPTIONS}
          searchable={false}
          placeholder="Loại hình"
          ariaLabel="Lọc theo loại hình tổ chức"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Không tìm thấy đơn vị phù hợp"
          text="Thử đổi từ khóa, trạng thái hoặc loại hình khác."
          action={
            canManage && !q && !statusFilter && !orgTypeFilter ? (
              <Btn variant="primary" onClick={openCreate}>+ Thêm Đơn vị</Btn>
            ) : undefined
          }
        />
      ) : (
        <div className="t-card t-card--flush t-table-wrap">
          <table className="t-table t-course-table">
            <thead>
              <tr>
                <th>Mã đơn vị</th>
                <th>Tên Đơn vị</th>
                <th>Loại hình</th>
                <th>Trưởng đơn vị</th>
                <th className="t-num-col">Môn học</th>
                <th className="t-num-col">Cán bộ &amp; GV</th>
                <th>Trạng thái</th>
                <th className="t-actions-col">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => {
                const selected = d.id === activeId;
                const isDeptActive = Boolean(d.is_active);
                return (
                  <tr
                    key={d.id}
                    onClick={() => setSelectedId(d.id)}
                    style={{
                      cursor: 'pointer',
                      ...(selected ? { backgroundColor: 'var(--brand-tint)' } : {}),
                    }}
                  >
                    <td>
                      <span className="t-code-pill">{d.code}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="t-course-table__link"
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', fontWeight: 600 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(d.id);
                        }}
                      >
                        {d.name}
                      </button>
                    </td>
                    <td>{ORG_TYPE_LABELS[d.org_type] || d.org_type}</td>
                    <td>{d.head_user_name || <span className="t-muted t-small">Chưa bổ nhiệm</span>}</td>
                    <td className="t-num-col tabular-nums">{d.courses_count ?? 0}</td>
                    <td className="t-num-col tabular-nums">{d.members_count ?? 0}</td>
                    <td>
                      <Tone tone={isDeptActive ? 'success' : 'muted'}>
                        {isDeptActive ? 'Hoạt động' : 'Không hoạt động'}
                      </Tone>
                    </td>
                    <td className="t-actions-col">
                      <div className="t-course-row-actions">
                        <button
                          type="button"
                          className="t-icon-action"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedId(d.id);
                          }}
                          aria-label={`Xem tổng quan ${d.name}`}
                          title="Xem tổng quan học thuật"
                        >
                          <IconEye size={16} />
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEdit(d);
                              }}
                              aria-label={`Chỉnh sửa ${d.name}`}
                              title="Chỉnh sửa đơn vị"
                            >
                              <IconEdit size={16} />
                            </button>
                            <button
                              type="button"
                              className={isDeptActive ? 't-icon-action t-icon-action--danger' : 't-icon-action'}
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(d);
                              }}
                              aria-label={isDeptActive ? `Khóa / Ngừng hoạt động ${d.name}` : `Mở khóa / Kích hoạt lại ${d.name}`}
                              title={isDeptActive ? 'Khóa / Ngừng hoạt động đơn vị' : 'Mở khóa / Chuyển về Hoạt động'}
                            >
                              {isDeptActive ? <IconLock size={16} /> : <IconUnlock size={16} />}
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
        </div>
      )}

      {activeId && (
        <Card
          title={
            summaryReq.data
              ? `Tổng quan học thuật: ${summaryReq.data.department.name} (${summaryReq.data.department.code})`
              : 'Hồ sơ điều hành Bộ môn'
          }
        >
          {summaryReq.loading ? (
            <Loading rows={3} />
          ) : summaryReq.error ? (
            <ErrorState error={summaryReq.error} onRetry={summaryReq.reload} />
          ) : summaryReq.data ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div className="t-stats">
                <StatCard label="Tổng môn học" value={summaryReq.data.courses.length} />
                <StatCard label="Lớp đang hoạt động" value={summaryReq.data.department.active_classes_count ?? 0} />
                <StatCard label="Cán bộ & Giáo viên" value={summaryReq.data.members.length} />
                <StatCard
                  label="Hồ sơ chờ duyệt"
                  value={summaryReq.data.pending_syllabus_courses.length + summaryReq.data.pending_curricula.length}
                />
              </div>

              <div className="t-grid-2">
                <div>
                  <h4 style={{ margin: '0 0 12px' }}>Đề cương môn học chờ phê duyệt</h4>
                  {summaryReq.data.pending_syllabus_courses.length === 0 ? (
                    <EmptyState title="Không có môn học chờ duyệt" />
                  ) : (
                    <div className="t-list">
                      {summaryReq.data.pending_syllabus_courses.map((c) => (
                        <div key={c.id} className="t-list-item">
                          <div>
                            <Link to={`/teaching/courses/${c.id}`} className="t-row-link">
                              {c.code} · {c.title}
                            </Link>
                            <div className="t-sub">
                              <Badge kind="lifecycleStatus" value={c.syllabus_status || 'PENDING_APPROVAL'} />
                              {c.instructor_name ? ` · ${c.instructor_name}` : ''}
                            </div>
                          </div>
                          {(canApproveAcademic || summaryReq.data?.can_approve_academic) && (
                            <Btn small variant="primary" onClick={() => approveCourse(c.id, c.title)}>
                              Duyệt ban hành
                            </Btn>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 style={{ margin: '0 0 12px' }}>Khung chương trình chờ phê duyệt</h4>
                  {summaryReq.data.pending_curricula.length === 0 ? (
                    <EmptyState title="Không có khung chương trình chờ duyệt" />
                  ) : (
                    <div className="t-list">
                      {summaryReq.data.pending_curricula.map((cu) => (
                        <div key={cu.id} className="t-list-item">
                          <div>
                            <Link to={`/teaching/curricula/${cu.id}`} className="t-row-link">
                              {cu.code} · {cu.title}
                            </Link>
                            <div className="t-sub">
                              <Badge kind="curriculum" value={cu.status} />
                            </div>
                          </div>
                          {(canApproveAcademic || summaryReq.data?.can_approve_academic) && (
                            <Btn small variant="primary" onClick={() => approveCurriculum(cu.id, cu.title)}>
                              Duyệt ban hành
                            </Btn>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <h4 style={{ margin: '0 0 12px' }}>Môn học thuộc đơn vị ({summaryReq.data.courses.length})</h4>
                {summaryReq.data.courses.length === 0 ? (
                  <EmptyState title="Chưa có môn học nào gắn với đơn vị này" />
                ) : (
                  <div className="t-table-wrap">
                    <table className="t-table">
                      <thead>
                        <tr>
                          <th>Mã môn</th>
                          <th>Tên môn học</th>
                          <th>Vai trò đơn vị</th>
                          <th>Trạng thái</th>
                          <th>Giảng viên phụ trách</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summaryReq.data.courses.map((c) => {
                          const rel = c.relation_type || 'OWNER';
                          const relTone = rel === 'OWNER' ? 'success' : rel === 'CO_TEACHING' ? 'info' : 'muted';
                          return (
                            <tr key={`${c.id}-${rel}`}>
                              <td><span className="edu-code">{c.code}</span></td>
                              <td>
                                <Link to={`/teaching/courses/${c.id}`} className="t-row-link">
                                  {c.title}
                                </Link>
                              </td>
                              <td>
                                <Tone tone={relTone}>{RELATION_LABELS[rel]}</Tone>
                              </td>
                              <td>
                                <Badge kind="course" value={c.status} />
                              </td>
                              <td>{c.instructor_name || <span className="t-sub">Chưa phân công</span>}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <div className="t-toolbar" style={{ marginBottom: 12 }}>
                  <h4 style={{ margin: 0 }}>Nhân sự &amp; Phân công kiêm nhiệm ({summaryReq.data.members.length})</h4>
                  {canManage && (
                    <Btn small variant="secondary" onClick={openAssignModal}>
                      + Phân công / Kiêm nhiệm nhân sự
                    </Btn>
                  )}
                </div>
                {summaryReq.data.members.length === 0 ? (
                  <EmptyState title="Chưa có nhân sự trực thuộc đơn vị này" />
                ) : (
                  <div className="t-table-wrap">
                    <table className="t-table">
                      <thead>
                        <tr>
                          <th>Mã NS</th>
                          <th>Họ tên &amp; Email</th>
                          <th>Chức danh tại đơn vị</th>
                          <th>Phân công</th>
                          <th>Vai trò hệ thống</th>
                          {canManage && <th className="actions">Thao tác</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {summaryReq.data.members.map((m) => {
                          const isPrimary = (m.membership_type || (m.is_primary_dept ? 'PRIMARY' : 'CONCURRENT')) === 'PRIMARY';
                          return (
                            <tr key={`${m.id}-${m.membership_id || m.membership_type || 'mem'}`}>
                              <td><span className="edu-code">{m.code}</span></td>
                              <td>
                                <strong>{m.full_name}</strong>
                                <div className="t-sub">{m.email}</div>
                              </td>
                              <td>{m.position_title || (isPrimary ? 'Thành viên cơ hữu' : 'Kiêm nhiệm')}</td>
                              <td>
                                <Tone tone={isPrimary ? 'success' : 'info'}>
                                  {isPrimary ? 'Đơn vị chính' : 'Kiêm nhiệm'}
                                </Tone>
                              </td>
                              <td>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                  {(m.roles || []).map((r) => (
                                    <Tone key={r} tone="neutral">{ROLE_LABELS[r] || dataReq.data?.roleLabels?.[r] || 'Thành viên'}</Tone>
                                  ))}
                                </div>
                              </td>
                              {canManage && (
                                <td className="actions">
                                  {m.membership_id && !isPrimary ? (
                                    <Btn
                                      small
                                      variant="danger"
                                      onClick={() => setRevokeMember({ membershipId: m.membership_id!, fullName: m.full_name })}
                                    >
                                      Thu hồi
                                    </Btn>
                                  ) : (
                                    <span className="t-sub">{isPrimary ? 'Cơ hữu' : 'Mặc định'}</span>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </Card>
      )}

      {modalDept && (
        <Modal
          title={modalDept === 'new' ? 'Thêm Đơn vị mới' : `Cập nhật ${modalDept.name}`}
          onClose={() => setModalDept(null)}
          width={620}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setModalDept(null)} disabled={busy}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="dept-modal-form" loading={busy}>
                {modalDept === 'new' ? 'Tạo đơn vị' : 'Lưu thay đổi'}
              </Btn>
            </>
          }
        >
          <form id="dept-modal-form" className="t-form-grid" onSubmit={submitForm}>
            <Field label="Mã đơn vị" required>
              <input
                className="t-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                placeholder="VD: DEPT-MATH"
              />
            </Field>
            <Field label="Loại hình tổ chức" asDiv>
              <SearchableSelect
                value={orgType}
                onChange={(val) => setOrgType(val as DepartmentOrgType)}
                options={ORG_TYPE_OPTIONS}
                searchable={false}
                ariaLabel="Loại hình tổ chức"
              />
            </Field>
            <Field label="Tên đơn vị" required wide>
              <input
                className="t-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="VD: Khoa Công nghệ Thông tin"
              />
            </Field>
            <Field label="Trưởng đơn vị" asDiv>
              <SearchableSelect
                value={headUserId}
                onChange={setHeadUserId}
                options={headOptions}
                placeholder="Chọn trưởng đơn vị..."
                searchPlaceholder="Tìm theo mã hoặc họ tên..."
                ariaLabel="Trưởng đơn vị"
              />
            </Field>
            <Field label="Trạng thái" asDiv>
              <SearchableSelect
                value={isActive ? 'active' : 'inactive'}
                onChange={(val) => setIsActive(val === 'active')}
                options={STATUS_FORM_OPTIONS}
                searchable={false}
                ariaLabel="Trạng thái đơn vị"
              />
            </Field>
            <Field label="Mô tả" wide>
              <textarea
                className="t-input"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Nhập mô tả chức năng, nhiệm vụ của đơn vị..."
              />
            </Field>
            {formErr && <p className="t-field__error t-field--wide" role="alert">{formErr}</p>}
          </form>
        </Modal>
      )}

      {assignOpen && (
        <Modal
          title="Phân công / Kiêm nhiệm nhân sự vào đơn vị"
          onClose={() => setAssignOpen(false)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setAssignOpen(false)} disabled={assignBusy}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="dept-assign-form" loading={assignBusy}>
                Lưu phân công
              </Btn>
            </>
          }
        >
          <form id="dept-assign-form" className="t-form-grid" onSubmit={submitAssignment}>
            <Field label="Nhân sự" required wide>
              <select className="t-input" value={assignUserId} onChange={(e) => setAssignUserId(e.target.value)} required>
                {staffCandidates.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name} ({u.code} · {u.roles.map((r) => ROLE_LABELS[r] || dataReq.data?.roleLabels?.[r] || 'Thành viên').join(', ')})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Loại phân công">
              <select
                className="t-input"
                value={assignType}
                onChange={(e) => setAssignType(e.target.value as 'PRIMARY' | 'CONCURRENT')}
              >
                <option value="CONCURRENT">Kiêm nhiệm thêm đơn vị này</option>
                <option value="PRIMARY">Đặt làm đơn vị chính</option>
              </select>
            </Field>
            <Field label="Chức danh tại đơn vị">
              <input
                className="t-input"
                value={assignPosition}
                onChange={(e) => setAssignPosition(e.target.value)}
                placeholder="VD: Giảng viên kiêm nhiệm, Trưởng bộ môn..."
              />
            </Field>
            <Field label="Hiệu lực từ ngày">
              <input type="date" className="t-input" value={assignFrom} onChange={(e) => setAssignFrom(e.target.value)} />
            </Field>
            <Field label="Hiệu lực đến ngày">
              <input type="date" className="t-input" value={assignTo} onChange={(e) => setAssignTo(e.target.value)} />
            </Field>
            <p className="t-sub t-field--wide" style={{ margin: 0 }}>
              Lưu ý: Chức danh hành chính tại đơn vị không tự động nâng quyền quản trị của tài khoản.
            </p>
            {assignErr && <p className="t-field__error t-field--wide" role="alert">{assignErr}</p>}
          </form>
        </Modal>
      )}

      {revokeMember && (
        <ConfirmDialog
          title={`Thu hồi phân công của "${revokeMember.fullName}"?`}
          message="Nhân sự sẽ không còn thuộc danh sách kiêm nhiệm của đơn vị này."
          confirmLabel="Thu hồi phân công"
          danger
          onCancel={() => setRevokeMember(null)}
          onConfirm={async () => {
            try {
              await teachingApi.removeDepartmentMembership(activeId, revokeMember.membershipId);
              toast({ tone: 'info', title: `Đã thu hồi phân công của "${revokeMember.fullName}"` });
              setRevokeMember(null);
              dataReq.reload();
              summaryReq.reload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không thể thu hồi phân công', detail: errMsg(ex) });
            }
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={
            deleteTarget.is_active
              ? `Khóa / Ngừng hoạt động đơn vị "${deleteTarget.name}"?`
              : `Mở khóa / Kích hoạt lại đơn vị "${deleteTarget.name}"?`
          }
          message={
            deleteTarget.is_active
              ? 'Đơn vị sẽ chuyển sang trạng thái Không hoạt động nhưng dữ liệu môn học và nhân sự cũ vẫn được bảo toàn.'
              : 'Đơn vị sẽ được chuyển về trạng thái Hoạt động trở lại.'
          }
          confirmLabel={deleteTarget.is_active ? 'Xác nhận khóa' : 'Xác nhận mở khóa'}
          danger={Boolean(deleteTarget.is_active)}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            const nextActive = !deleteTarget.is_active;
            try {
              await teachingApi.updateDepartment(deleteTarget.id, { is_active: nextActive });
              toast({
                tone: nextActive ? 'success' : 'info',
                title: nextActive
                  ? `Đã kích hoạt lại "${deleteTarget.name}" (Hoạt động)`
                  : `Đã chuyển "${deleteTarget.name}" sang Không hoạt động`,
              });
              setDeleteTarget(null);
              dataReq.reload();
              summaryReq.reload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không thể cập nhật trạng thái đơn vị', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </div>
  );
};
