/**
 * Quản lý Tổ chức Khoa / Bộ môn & Không gian xử lý học thuật cấp Bộ môn (Trưởng bộ môn / Quản trị).
 */
import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DepartmentItem, ManagedUserItem, masterApi, teachingApi } from '../../api';
import {
  ActionMenu,
  Badge,
  Btn,
  Card,
  CodeChip,
  ConfirmDialog,
  ContentTypeSymbol,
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
  normalizeViText,
  useAsync,
  useToast,
  UiSelect,
} from '../../ui';
import { IconCheck, IconEdit, IconEye, IconGraduation, IconLayers, IconLock, IconPlus, IconTrash, IconUnlock } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import { DepartmentFormModal, DepartmentOrgType, ORG_TYPE_OPTIONS } from './DepartmentFormModal';

const ORG_TYPE_LABELS: Record<DepartmentOrgType, string> = {
  ORGANIZATION: 'Đơn vị chủ quản',
  FACULTY: 'Khoa chuyên môn',
  DEPARTMENT: 'Bộ môn / Tổ chuyên môn',
  CENTER: 'Trung tâm đào tạo',
};

const OrgUnitSymbol: React.FC<{ orgType: DepartmentOrgType; size?: 'sm' | 'md' }> = ({
  orgType,
  size = 'sm',
}) => {
  const iconSize = size === 'sm' ? 14 : 18;
  switch (orgType) {
    case 'ORGANIZATION':
      return (
        <span className={`trn-symbol trn-symbol--${size} trn-symbol--primary`} aria-hidden="true">
          <svg
            width={iconSize}
            height={iconSize}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 21h18" />
            <path d="M5 21V9l7-5 7 5v12" />
            <path d="M9 21v-5h6v5" />
            <path d="M9 12h.01M15 12h.01" />
          </svg>
        </span>
      );
    case 'CENTER':
      return (
        <span className={`trn-symbol trn-symbol--${size} trn-symbol--accent`} aria-hidden="true">
          <svg
            width={iconSize}
            height={iconSize}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 21h20" />
            <path d="M4 21V8l8-4 8 4v13" />
            <path d="M9 21v-4a3 3 0 0 1 6 0v4" />
            <path d="M12 8v3" />
          </svg>
        </span>
      );
    case 'FACULTY':
      return (
        <span className={`trn-symbol trn-symbol--${size} trn-symbol--info`} aria-hidden="true">
          <IconGraduation size={iconSize} />
        </span>
      );
    case 'DEPARTMENT':
    default:
      return (
        <span className={`trn-symbol trn-symbol--${size} trn-symbol--success`} aria-hidden="true">
          <IconLayers size={iconSize} />
        </span>
      );
  }
};

const ORG_TYPE_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'Tất cả loại hình' },
  ...ORG_TYPE_OPTIONS,
];

const RELATION_LABELS: Record<'OWNER' | 'CO_TEACHING' | 'CONSUMER', string> = {
  OWNER: 'Chủ quản môn học',
  CO_TEACHING: 'Phối hợp giảng dạy',
  CONSUMER: 'Đơn vị sử dụng',
};

const PERSONNEL_ROLES = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'ACADEMIC_STAFF',
  'HEAD_OF_UNIT',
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
  HEAD_OF_UNIT: 'Trưởng đơn vị',
  HEAD_OF_DEPARTMENT: 'Trưởng bộ môn',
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
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'inactive'>('');
  const [orgTypeFilter, setOrgTypeFilter] = useState<'' | DepartmentOrgType>('');
  const urlDeptId = sp.get('dept') || '';
  const setSelectedId = (id: string) => {
    const next = new URLSearchParams(sp);
    if (id) next.set('dept', id);
    else next.delete('dept');
    setSp(next, { replace: true });
  };
  const [modalDept, setModalDept] = useState<null | 'new' | DepartmentItem>(null);
  const [toggleTarget, setToggleTarget] = useState<DepartmentItem | null>(null);
  const [hardDeleteTarget, setHardDeleteTarget] = useState<DepartmentItem | null>(null);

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
  const canDelete = Boolean(dataReq.data?.capabilities?.can_delete) || roles.some((r) => r === 'ADMIN' || r === 'SUPER_ADMIN');
  const canApproveAcademic = roles.some((r) => ['ADMIN', 'SUPER_ADMIN', 'HEAD_OF_UNIT', 'HEAD_OF_DEPARTMENT', 'ACADEMIC_STAFF'].includes(r));

  const departments = dataReq.data?.departments || [];
  const activeId = (urlDeptId && departments.some((d) => d.id === urlDeptId) ? urlDeptId : '') || meReq.data?.user?.department_id || departments[0]?.id || '';
  const activeDept = departments.find((d) => d.id === activeId) || null;
  const summaryReq = useAsync(
    () => (activeId ? teachingApi.getDepartmentSummary(activeId) : Promise.resolve(null)),
    [activeId]
  );

  const filtered = useMemo(() => {
    const needle = normalizeViText(q);
    return departments.filter((d) => {
      if (statusFilter === 'active' && !d.is_active) return false;
      if (statusFilter === 'inactive' && d.is_active) return false;
      if (orgTypeFilter && d.org_type !== orgTypeFilter) return false;
      if (!needle) return true;
      return normalizeViText(`${d.code} ${d.name} ${d.head_user_name || ''}`).includes(needle);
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
      u.roles.some((r) => ['HEAD_OF_UNIT', 'HEAD_OF_DEPARTMENT', 'INSTRUCTOR', 'ACADEMIC_STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(r))
    );
  }, [dataReq.data]);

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

  const openEditMemberPosition = (m: NonNullable<typeof summaryReq.data>['members'][number]) => {
    setAssignUserId(m.id);
    setAssignType(m.membership_type || (m.is_primary_dept ? 'PRIMARY' : 'CONCURRENT'));
    setAssignPosition(m.position_title || m.position_label || '');
    setAssignFrom(m.effective_from || '');
    setAssignTo(m.effective_to || '');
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
    setModalDept('new');
  };

  const openEdit = (d: DepartmentItem) => {
    setModalDept(d);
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

  const computedPositions = useMemo(() => {
    if (summaryReq.data?.personnel_positions && summaryReq.data.personnel_positions.length > 0) {
      return summaryReq.data.personnel_positions;
    }
    const members = (summaryReq.data?.members || []).filter(isPersonnel);
    const counts = new Map<string, number>();
    for (const m of members) {
      const title =
        m.position_label ||
        m.position_title ||
        (m.roles || []).map((r) => dataReq.data?.roleLabels?.[r] || ROLE_LABELS[r]).filter(Boolean)[0] ||
        'Cán bộ chuyên môn';
      counts.set(title, (counts.get(title) || 0) + 1);
    }
    return [...counts.entries()].map(([title, count]) => ({ title, count }));
  }, [summaryReq.data, dataReq.data]);

  if (dataReq.loading) return <div className="t-page"><Loading rows={6} /></div>;
  if (dataReq.error) return <div className="t-page"><ErrorState error={dataReq.error} onRetry={dataReq.reload} /></div>;

  return (
    <div className="t-page">
      <PageHeader
        title="Cơ cấu Đơn vị"
        subtitle={`Tổng ${departments.length.toLocaleString('vi-VN')} đơn vị`}
        actions={
          canManage ? (
            <Btn variant="primary" onClick={openCreate} icon={<IconPlus size={16} />}>
              Thêm Đơn vị
            </Btn>
          ) : undefined
        }
      />

      <div className="trn-master-detail">
        <aside className="trn-master-pane" aria-label="Danh sách đơn vị">
          <div className="trn-master-pane__toolbar">
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Tìm mã, tên, trưởng đơn vị..."
              label="Tìm kiếm đơn vị"
            />
            <SearchableSelect
              value={statusFilter}
              onChange={(val) => setStatusFilter(val as '' | 'active' | 'inactive')}
              options={[
                { value: '', label: 'Tất cả trạng thái' },
                { value: 'active', label: 'Đang hoạt động' },
                { value: 'inactive', label: 'Ngừng hoạt động' },
              ]}
              searchable={false}
              placeholder="Trạng thái"
              ariaLabel="Lọc trạng thái đơn vị"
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

          <div className="trn-master-pane__scroll">
            {filtered.length === 0 ? (
              <EmptyState
                title="Không có đơn vị khớp bộ lọc"
                text="Thử xóa từ khóa hoặc chọn trạng thái khác."
              />
            ) : (
              filtered.map((d) => {
                const selected = d.id === activeId;
                const isDeptActive = Boolean(d.is_active);
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={`trn-tree-node trn-tree-node--dept${selected ? ' is-selected' : ''}`}
                    onClick={() => setSelectedId(d.id)}
                    aria-current={selected ? 'true' : undefined}
                  >
                    <OrgUnitSymbol orgType={d.org_type} size="sm" />
                    <span className="trn-dept-node__body">
                      <span className="trn-dept-node__head">
                        <CodeChip>{d.code}</CodeChip>
                        {!isDeptActive && <Tone tone="muted">Ngừng</Tone>}
                      </span>
                      <span className="trn-dept-node__name">{d.name}</span>
                      <span className="trn-dept-node__type">{ORG_TYPE_LABELS[d.org_type] || d.org_type}</span>
                      <span className="trn-dept-node__metrics tabular-nums">
                        <span>{d.cohorts_count ?? 0} khóa</span>
                        <span>{d.active_classes_count ?? 0} lớp</span>
                        <span>{d.courses_count ?? 0} môn</span>
                        <span>{d.instructors_count ?? 0} GV</span>
                        <span>{d.students_count ?? 0} HS</span>
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <div className="trn-detail-pane">
          {!activeId ? (
            <Card>
              <EmptyState title="Chọn một đơn vị ở danh sách bên trái" text="Thông tin điều hành học thuật, nhân sự và môn học trực thuộc sẽ hiển thị tại đây." />
            </Card>
          ) : (
            <Card
              title={
                activeDept ? (
                  <span className="t-title-inline">
                    <OrgUnitSymbol orgType={activeDept.org_type} size="md" />
                    <span>
                      {summaryReq.data
                        ? `${summaryReq.data.department.name} (${summaryReq.data.department.code})`
                        : activeDept.name}
                    </span>
                  </span>
                ) : (
                  'Hồ sơ điều hành Đơn vị'
                )
              }
              actions={
                activeDept && (
                  <div className="t-actions">
                    <Tone tone={activeDept.is_active ? 'success' : 'muted'}>
                      {activeDept.is_active ? 'Hoạt động' : 'Không hoạt động'}
                    </Tone>
                    {canManage && (
                      <button
                        type="button"
                        className="t-icon-action"
                        onClick={() => openEdit(activeDept)}
                        aria-label={`Chỉnh sửa đơn vị ${activeDept.name}`}
                        title="Chỉnh sửa đơn vị"
                      >
                        <IconEdit size={16} />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="t-icon-action t-icon-action--danger"
                        onClick={() => setHardDeleteTarget(activeDept)}
                        aria-label={`Xóa đơn vị ${activeDept.name}`}
                        title="Xóa vĩnh viễn đơn vị"
                      >
                        <IconTrash size={16} />
                      </button>
                    )}
                    {canManage && (
                      <ActionMenu
                        items={[
                          {
                            id: 'edit-dept',
                            label: 'Chỉnh sửa đơn vị',
                            icon: <IconEdit size={15} />,
                            onClick: () => openEdit(activeDept),
                          },
                          {
                            id: 'toggle-dept',
                            label: activeDept.is_active ? 'Khóa / Ngừng hoạt động' : 'Mở khóa / Kích hoạt lại',
                            icon: activeDept.is_active ? <IconLock size={15} /> : <IconUnlock size={15} />,
                            onClick: () => setToggleTarget(activeDept),
                          },
                          ...(canDelete
                            ? [
                                {
                                  id: 'delete-dept',
                                  label: 'Xóa vĩnh viễn đơn vị',
                                  icon: <IconTrash size={15} />,
                                  tone: 'danger' as const,
                                  onClick: () => setHardDeleteTarget(activeDept),
                                },
                              ]
                            : []),
                        ]}
                      />
                    )}
                  </div>
                )
              }
            >
              {activeDept && (
                <div className="t-muted t-small" style={{ marginBottom: 14 }}>
                  {ORG_TYPE_LABELS[activeDept.org_type] || activeDept.org_type} · Trưởng đơn vị:{' '}
                  <strong>{activeDept.head_user_name || 'Chưa bổ nhiệm'}</strong>
                </div>
              )}
              {summaryReq.loading ? (
                <Loading rows={3} />
              ) : summaryReq.error ? (
                <ErrorState error={summaryReq.error} onRetry={summaryReq.reload} />
              ) : summaryReq.data ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  <div className="t-stats t-stats--3col">
                    <StatCard label="Tổng số Khóa học" value={summaryReq.data.department.cohorts_count ?? 0} />
                    <StatCard label="Lớp đang hoạt động" value={summaryReq.data.department.active_classes_count ?? 0} />
                    <StatCard label="Tổng số Môn học" value={summaryReq.data.department.courses_count ?? summaryReq.data.courses.length} />
                    <StatCard label="Khung chương trình" value={summaryReq.data.department.curricula_count ?? 0} />
                    <StatCard label="Số Giảng viên" value={summaryReq.data.department.instructors_count ?? 0} />
                    <StatCard label="Số Học sinh" value={summaryReq.data.department.students_count ?? 0} />
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'baseline',
                      justifyContent: 'space-between',
                      gap: '8px 16px',
                      padding: '12px 16px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface-subtle)',
                    }}
                  >
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                      Chức vụ nhân sự tại đơn vị{' '}
                      <span className="t-muted t-small" style={{ fontWeight: 500 }}>
                        ({summaryReq.data.members.length} nhân sự · không bao gồm học sinh)
                      </span>
                    </div>
                    <div className="t-small tabular-nums" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', color: 'var(--text-secondary)' }}>
                      {computedPositions.length === 0 ? (
                        <span className="t-muted">Chưa phân công nhân sự</span>
                      ) : (
                        computedPositions.map((pos, idx) => (
                          <span key={pos.title}>
                            {idx > 0 && <span className="t-muted" style={{ marginRight: 12 }}>·</span>}
                            <strong style={{ color: 'var(--brand-ink)' }}>{pos.title}</strong>: {pos.count}
                          </span>
                        ))
                      )}
                    </div>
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
                                <Btn
                                  small
                                  variant="primary"
                                  icon={<IconCheck size={14} />}
                                  title="Phê duyệt và ban hành"
                                  onClick={() => approveCourse(c.id, c.title)}
                                >
                                  Duyệt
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
                                <Btn
                                  small
                                  variant="primary"
                                  icon={<IconCheck size={14} />}
                                  title="Phê duyệt và ban hành"
                                  onClick={() => approveCurriculum(cu.id, cu.title)}
                                >
                                  Duyệt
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
                        <table
                          className="t-table t-course-table t-sub-compact"
                          style={{ tableLayout: 'fixed', width: '100%', minWidth: 820 }}
                        >
                          <colgroup>
                            <col style={{ width: '13%' }} />
                            <col style={{ width: '28%' }} />
                            <col style={{ width: '16%' }} />
                            <col style={{ width: '14%' }} />
                            <col style={{ width: '21%' }} />
                            <col style={{ width: '8%' }} />
                          </colgroup>
                          <thead>
                            <tr>
                              <th className="t-code-col">Mã môn</th>
                              <th>Tên môn học</th>
                              <th>Vai trò đơn vị</th>
                              <th>Trạng thái</th>
                              <th>Giảng viên phụ trách</th>
                              <th className="t-actions-col">Thao tác</th>
                            </tr>
                          </thead>
                          <tbody>
                            {summaryReq.data.courses.map((c) => {
                              const rel = c.relation_type || 'OWNER';
                              const relTone = rel === 'OWNER' ? 'success' : rel === 'CO_TEACHING' ? 'info' : 'muted';
                              return (
                                <tr key={`${c.id}-${rel}`}>
                                  <td className="t-code-col">{c.code}</td>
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
                                  <td>{c.instructor_name || '—'}</td>
                                  <td className="t-actions-col">
                                    <div className="t-course-row-actions">
                                      <Link
                                        to={`/teaching/courses/${c.id}`}
                                        className="t-icon-action"
                                        aria-label={`Xem chi tiết môn học ${c.title}`}
                                        title="Xem chi tiết môn học"
                                      >
                                        <IconEye size={15} />
                                      </Link>
                                    </div>
                                  </td>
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
                      <h4 style={{ margin: 0 }}>Nhân sự &amp; Chức vụ không bao gồm học sinh ({summaryReq.data.members.length})</h4>
                      {canManage && (
                        <Btn
                          small
                          variant="secondary"
                          onClick={openAssignModal}
                          icon={<IconPlus size={14} />}
                          title="Phân công hoặc kiêm nhiệm nhân sự"
                        >
                          Phân công
                        </Btn>
                      )}
                    </div>
                    {summaryReq.data.members.length === 0 ? (
                      <EmptyState title="Chưa có nhân sự trực thuộc đơn vị này" />
                    ) : (
                      <div className="t-table-wrap">
                        <table
                          className="t-table t-course-table t-sub-compact"
                          style={{ tableLayout: 'fixed', width: '100%', minWidth: 860 }}
                        >
                          <colgroup>
                            <col style={{ width: '11%' }} />
                            <col style={{ width: '26%' }} />
                            <col style={{ width: '17%' }} />
                            <col style={{ width: '13%' }} />
                            <col style={{ width: canManage ? '23%' : '33%' }} />
                            {canManage && <col style={{ width: '10%' }} />}
                          </colgroup>
                          <thead>
                            <tr>
                              <th className="t-code-col">Mã NS</th>
                              <th>Họ tên &amp; Email</th>
                              <th>Chức vụ tại đơn vị</th>
                              <th>Phân công</th>
                              <th>Vai trò hệ thống</th>
                              {canManage && <th className="t-actions-col">Thao tác</th>}
                            </tr>
                          </thead>
                          <tbody>
                            {summaryReq.data.members.map((m) => {
                              const isPrimary = (m.membership_type || (m.is_primary_dept ? 'PRIMARY' : 'CONCURRENT')) === 'PRIMARY';
                              return (
                                <tr key={`${m.id}-${m.membership_id || m.membership_type || 'mem'}`}>
                                  <td className="t-code-col">{m.code}</td>
                                  <td>
                                    <div className="trn-cell-stack">
                                      <strong>{m.full_name}</strong>
                                      <div className="t-sub">{m.email}</div>
                                    </div>
                                  </td>
                                  <td>{m.position_label || m.position_title || (isPrimary ? 'Thành viên cơ hữu' : 'Kiêm nhiệm')}</td>
                                  <td>
                                    <Tone tone={isPrimary ? 'success' : 'info'}>
                                      {isPrimary ? 'Đơn vị chính' : 'Kiêm nhiệm'}
                                    </Tone>
                                  </td>
                                  <td>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                      {(m.roles || []).map((r) => (
                                        <Tone key={r} tone="neutral">{dataReq.data?.roleLabels?.[r] || ROLE_LABELS[r] || 'Thành viên'}</Tone>
                                      ))}
                                    </div>
                                  </td>
                                  {canManage && (
                                    <td className="t-actions-col">
                                      <div className="t-course-row-actions">
                                        <button
                                          type="button"
                                          className="t-icon-action"
                                          onClick={() => openEditMemberPosition(m)}
                                          aria-label={`Cập nhật chức vụ cho ${m.full_name}`}
                                          title="Cập nhật chức vụ tại đơn vị"
                                        >
                                          <IconEdit size={15} />
                                        </button>
                                        {m.membership_id && !isPrimary && (
                                          <button
                                            type="button"
                                            className="t-icon-action t-icon-action--danger"
                                            onClick={() => setRevokeMember({ membershipId: m.membership_id!, fullName: m.full_name })}
                                            aria-label={`Thu hồi phân công kiêm nhiệm của ${m.full_name}`}
                                            title="Thu hồi phân công kiêm nhiệm"
                                          >
                                            <IconTrash size={15} />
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
                  </div>
                </div>
              ) : null}
            </Card>
          )}
        </div>
      </div>

      {modalDept && (
        <DepartmentFormModal
          department={modalDept}
          departments={departments}
          headCandidates={headCandidates}
          roleLabels={dataReq.data?.roleLabels}
          onClose={() => setModalDept(null)}
          onSaved={(createdId) => {
            if (createdId) setSelectedId(createdId);
            setModalDept(null);
            dataReq.reload();
            summaryReq.reload();
          }}
        />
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
              <UiSelect className="t-input" value={assignUserId} onChange={(e) => setAssignUserId(e.target.value)} required>
                {staffCandidates.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name} ({u.code} - {u.roles.map((r) => dataReq.data?.roleLabels?.[r] || ROLE_LABELS[r] || 'Thành viên').join(', ')})
                  </option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Loại phân công">
              <UiSelect
                className="t-input"
                value={assignType}
                onChange={(e) => setAssignType(e.target.value as 'PRIMARY' | 'CONCURRENT')}
              >
                <option value="CONCURRENT">Kiêm nhiệm thêm đơn vị này</option>
                <option value="PRIMARY">Đặt làm đơn vị chính</option>
              </UiSelect>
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

      {toggleTarget && (
        <ConfirmDialog
          title={
            toggleTarget.is_active
              ? `Khóa / Ngừng hoạt động đơn vị "${toggleTarget.name}"?`
              : `Mở khóa / Kích hoạt lại đơn vị "${toggleTarget.name}"?`
          }
          message={
            toggleTarget.is_active
              ? 'Đơn vị sẽ chuyển sang trạng thái Không hoạt động nhưng dữ liệu môn học và nhân sự cũ vẫn được bảo toàn.'
              : 'Đơn vị sẽ được chuyển về trạng thái Hoạt động trở lại.'
          }
          confirmLabel={toggleTarget.is_active ? 'Xác nhận khóa' : 'Xác nhận mở khóa'}
          danger={Boolean(toggleTarget.is_active)}
          onCancel={() => setToggleTarget(null)}
          onConfirm={async () => {
            const nextActive = !toggleTarget.is_active;
            try {
              await teachingApi.updateDepartment(toggleTarget.id, { is_active: nextActive });
              toast({
                tone: nextActive ? 'success' : 'info',
                title: nextActive
                  ? `Đã kích hoạt lại "${toggleTarget.name}" (Hoạt động)`
                  : `Đã chuyển "${toggleTarget.name}" sang Không hoạt động`,
              });
              setToggleTarget(null);
              dataReq.reload();
              summaryReq.reload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không thể cập nhật trạng thái đơn vị', detail: errMsg(ex) });
            }
          }}
        />
      )}

      {hardDeleteTarget && (
        <ConfirmDialog
          title={`Xóa ${ORG_TYPE_LABELS[hardDeleteTarget.org_type].toLowerCase()} "${hardDeleteTarget.name}"?`}
          message={`Thao tác này sẽ xóa vĩnh viễn ${ORG_TYPE_LABELS[hardDeleteTarget.org_type].toLowerCase()} "${hardDeleteTarget.name}" (${hardDeleteTarget.code}). Các khóa học, lớp học, môn học, khung chương trình và nhân sự đang gắn với đơn vị này sẽ được gỡ liên kết đơn vị an toàn mà không bị xóa mất dữ liệu học tập.`}
          confirmLabel="Xác nhận xóa đơn vị"
          danger
          onCancel={() => setHardDeleteTarget(null)}
          onConfirm={async () => {
            try {
              await teachingApi.deleteDepartment(hardDeleteTarget.id);
              toast({
                tone: 'success',
                title: `Đã xóa "${hardDeleteTarget.name}" khỏi cơ cấu đơn vị`,
              });
              const deletedId = hardDeleteTarget.id;
              setHardDeleteTarget(null);
              if (urlDeptId === deletedId) setSelectedId('');
              dataReq.reload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không thể xóa đơn vị', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </div>
  );
};
