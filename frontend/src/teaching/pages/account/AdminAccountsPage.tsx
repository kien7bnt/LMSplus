import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getRoleDisplayName } from '../../../components/elearning/AuthPage';
import { ManagedUserItem, RbacRoleInfo, teachingApi } from '../../api';
import { Btn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Pagination,
  SearchInput,
  Tone,
  errMsg,
  useAsync,
  useToast } from '../../ui';
import { IconEdit, IconLock, IconUnlock, IconPlus } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import { AccountFormModal } from './AccountFormModal';

const DEFAULT_ROLE_KEYS = [
  'STUDENT',
  'INSTRUCTOR',
  'TEACHING_ASSISTANT',
  'HEAD_OF_DEPARTMENT',
  'ACADEMIC_STAFF',
  'ADMIN',
  'SUPER_ADMIN',
];

const ACCOUNT_STATUS_OPTIONS: SelectOption[] = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'active', label: 'Đang hoạt động' },
  { value: 'inactive', label: 'Đã vô hiệu' },
];

const ACCOUNT_SORT_OPTIONS: SelectOption[] = [
  { value: 'newest', label: 'Thứ tự mới nhất' },
  { value: 'oldest', label: 'Thứ tự cũ nhất' },
  { value: 'name_asc', label: 'Tên A → Z' },
  { value: 'code_asc', label: 'Mã số A → Z' },
];

const ROLE_TONE_MAP: Record<string, 'success' | 'warning' | 'danger' | 'info' | 'muted' | 'neutral'> = {
  SUPER_ADMIN: 'danger',
  ADMIN: 'danger',
  INSTRUCTOR: 'info',
  TEACHING_ASSISTANT: 'info',
  ASSISTANT: 'info',
  STUDENT: 'warning',
  HEAD_OF_DEPARTMENT: 'success',
  ACADEMIC_STAFF: 'success',
};

export const AdminAccountsPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [deptFilter, setDeptFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'inactive'>('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name_asc' | 'code_asc'>('newest');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState(12);
  const [modalUser, setModalUser] = useState<null | 'new' | ManagedUserItem>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<ManagedUserItem | null>(null);

  const dataReq = useAsync(async () => {
    const [usersRes, deptRes, rbacRes] = await Promise.all([
      teachingApi.listUsers({ include_inactive: 1 }),
      teachingApi.listDepartments(),
      teachingApi.getRbacRoles().catch(() => null),
    ]);
    return {
      users: usersRes.items || [],
      roleLabels: usersRes.role_labels || {},
      canManage: usersRes.capabilities?.can_manage ?? false,
      departments: deptRes.items || [],
      rbacRoles: rbacRes?.roles || [],
    };
  }, []);

  const assignableRoles: Array<Pick<RbacRoleInfo, 'key' | 'name' | 'is_custom' | 'base_role_key' | 'tone'>> = useMemo(() => {
    if (dataReq.data?.rbacRoles && dataReq.data.rbacRoles.length > 0) {
      return dataReq.data.rbacRoles;
    }
    return DEFAULT_ROLE_KEYS.map((key) => ({
      key,
      name: getRoleDisplayName(key, dataReq.data?.roleLabels),
      is_custom: false,
      base_role_key: null,
      tone: 'neutral' as const,
    }));
  }, [dataReq.data?.rbacRoles, dataReq.data?.roleLabels]);

  const roleLabelsMap = useMemo(() => {
    const map: Record<string, string> = { ...(dataReq.data?.roleLabels || {}) };
    assignableRoles.forEach((r) => {
      map[r.key] = r.name;
    });
    return map;
  }, [dataReq.data?.roleLabels, assignableRoles]);

  const roleMetaMap = useMemo(
    () => new Map(assignableRoles.map((r) => [r.key, r])),
    [assignableRoles]
  );

  const roleFilterOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Tất cả vai trò' },
      ...assignableRoles.map((r) => ({
        value: r.key,
        label: r.is_custom ? `${r.name} (Tùy biến)` : r.name,
      })),
    ],
    [assignableRoles]
  );

  const isPureStudentRoles = (rolesList: string[]) =>
    rolesList.length > 0 &&
    rolesList.every((r) => r === 'STUDENT' || roleMetaMap.get(r)?.base_role_key === 'STUDENT');

  const deptMap = useMemo(() => {
    const m = new Map<string, string>();
    (dataReq.data?.departments || []).forEach((d) => m.set(d.id, d.name));
    return m;
  }, [dataReq.data?.departments]);

  const deptFilterOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Tất cả đơn vị' },
      ...(dataReq.data?.departments || []).map((d) => ({
        value: d.id,
        code: d.code,
        label: d.name,
      })),
    ],
    [dataReq.data?.departments]
  );

  const openCreate = () => {
    setModalUser('new');
  };

  const openEdit = (u: ManagedUserItem) => {
    setModalUser(u);
  };

  const items = useMemo(() => {
    const filtered = (dataReq.data?.users || []).filter((u) => {
      if (statusFilter === 'active' && !u.is_active) return false;
      if (statusFilter === 'inactive' && u.is_active) return false;
      if (roleFilter && !u.roles.includes(roleFilter)) return false;
      if (deptFilter && (u.department_id || '') !== deptFilter) return false;
      if (q.trim() && !`${u.code} ${u.full_name} ${u.email}`.toLowerCase().includes(q.trim().toLowerCase())) return false;
      return true;
    });
    const list = [...filtered];
    if (sortBy === 'name_asc') {
      list.sort((a, b) => a.full_name.localeCompare(b.full_name, 'vi', { sensitivity: 'base' }));
    } else if (sortBy === 'code_asc') {
      list.sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true, sensitivity: 'base' }));
    } else if (sortBy === 'oldest') {
      list.reverse();
    }
    return list;
  }, [dataReq.data?.users, statusFilter, roleFilter, deptFilter, q, sortBy]);
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedItems = items.slice((safePage - 1) * pageSize, safePage * pageSize);
  const canManage = dataReq.data?.canManage ?? false;

  return (
    <div className="t-page">
      <PageHeader
        title="Tài khoản người dùng"
        subtitle={`Tổng ${items.length.toLocaleString('vi-VN')} tài khoản`}
        actions={
          <div className="t-actions">
            <Btn variant="secondary" onClick={() => navigate('/admin/roles')}>
              Vai trò &amp; Phân quyền
            </Btn>
            {canManage && (
              <Btn variant="primary" onClick={openCreate} icon={<IconPlus size={16} />}>
                Tạo tài khoản
              </Btn>
            )}
          </div>
        }
      />

      <div className="t-course-toolbar">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Tìm theo họ tên, mã số, email..."
          label="Tìm kiếm tài khoản"
        />
        <SearchableSelect
          value={deptFilter}
          onChange={(val) => {
            setDeptFilter(val);
            setPage(1);
          }}
          options={deptFilterOptions}
          placeholder="Đơn vị"
          searchPlaceholder="Tìm đơn vị theo mã hoặc tên..."
          ariaLabel="Lọc theo đơn vị"
        />
        <SearchableSelect
          value={roleFilter}
          onChange={(val) => {
            setRoleFilter(val);
            setPage(1);
          }}
          options={roleFilterOptions}
          searchable={false}
          placeholder="Vai trò"
          ariaLabel="Lọc theo vai trò"
        />
        <SearchableSelect
          value={statusFilter}
          onChange={(val) => {
            setStatusFilter(val as '' | 'active' | 'inactive');
            setPage(1);
          }}
          options={ACCOUNT_STATUS_OPTIONS}
          searchable={false}
          placeholder="Trạng thái"
          ariaLabel="Lọc theo trạng thái tài khoản"
        />
        <SearchableSelect
          value={sortBy}
          onChange={(val) => {
            setSortBy(val as 'newest' | 'oldest' | 'name_asc' | 'code_asc');
            setPage(1);
          }}
          options={ACCOUNT_SORT_OPTIONS}
          searchable={false}
          placeholder="Sắp xếp theo"
          ariaLabel="Sắp xếp danh sách tài khoản"
        />
      </div>

      {dataReq.loading && !dataReq.data && <Loading rows={5} />}
      {dataReq.error && <ErrorState error={dataReq.error} onRetry={dataReq.reload} />}
      {!dataReq.loading && !dataReq.error && (
        items.length === 0 ? (
          <EmptyState
            title="Không tìm thấy tài khoản nào"
            text={q.trim() || roleFilter || deptFilter || statusFilter ? 'Thử đổi từ khóa tìm kiếm hoặc bộ lọc.' : 'Chưa có tài khoản trong hệ thống.'}
            action={
              canManage && !q.trim() && !roleFilter && !deptFilter && !statusFilter ? (
                <Btn variant="primary" onClick={openCreate} icon={<IconPlus size={16} />}>Tạo tài khoản</Btn>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="t-card t-card--flush t-table-wrap" aria-busy={dataReq.loading}>
              <table className="t-table t-course-table">
                <thead>
                  <tr>
                    <th>Mã số</th>
                    <th>Họ và tên</th>
                    <th>Email</th>
                    <th>Vai trò</th>
                    <th>Đơn vị</th>
                    <th className="center">Trạng thái</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedItems.map((u) => {
                    const isProtectedAdmin = u.roles.includes('ADMIN') || u.roles.includes('SUPER_ADMIN');
                    return (
                      <tr key={u.id}>
                        <td><span className="t-code-plain tabular-nums">{u.code}</span></td>
                        <td>{u.full_name}</td>
                        <td className="t-nowrap">{u.email}</td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {u.roles.map((r) => (
                              <Tone key={r} tone={ROLE_TONE_MAP[r] || roleMetaMap.get(r)?.tone || 'neutral'}>
                                {getRoleDisplayName(r, roleLabelsMap)}
                              </Tone>
                            ))}
                          </div>
                        </td>
                        <td>
                          {isPureStudentRoles(u.roles)
                            ? 'Học viên (theo lớp)'
                            : u.department_id
                              ? deptMap.get(u.department_id) || 'Đơn vị không xác định'
                              : 'Toàn hệ thống / Chưa gán'}
                        </td>
                        <td className="center">
                          <Tone tone={u.is_active ? 'success' : 'danger'}>
                            {u.is_active ? 'Đang hoạt động' : 'Đã vô hiệu'}
                          </Tone>
                        </td>
                        <td className="t-actions-col">
                          {canManage ? (
                            <div className="t-course-row-actions">
                              <button
                                type="button"
                                className="t-icon-action"
                                onClick={() => openEdit(u)}
                                aria-label={`Chỉnh sửa tài khoản ${u.full_name}`}
                                title="Chỉnh sửa tài khoản & phân quyền"
                              >
                                <IconEdit size={16} />
                              </button>
                              {!isProtectedAdmin && (
                                <button
                                  type="button"
                                  className={u.is_active ? 't-icon-action t-icon-action--danger' : 't-icon-action'}
                                  onClick={() => setDeactivateTarget(u)}
                                  aria-label={u.is_active ? `Vô hiệu hóa ${u.full_name}` : `Mở khóa ${u.full_name}`}
                                  title={u.is_active ? 'Khóa / Vô hiệu hóa tài khoản' : 'Mở khóa / Kích hoạt lại tài khoản'}
                                >
                                  {u.is_active ? <IconLock size={16} /> : <IconUnlock size={16} />}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="t-sub">Chỉ xem</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <Pagination
                page={safePage}
                pageSize={pageSize}
                total={items.length}
                itemLabel="tài khoản"
                alwaysShow
                onChange={setPage}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  setPage(1);
                }}
              />
            </div>
          </>
        )
      )}

      {modalUser && (
        <AccountFormModal
          user={modalUser}
          assignableRoles={assignableRoles}
          departments={dataReq.data?.departments || []}
          onClose={() => setModalUser(null)}
          onSaved={() => {
            setModalUser(null);
            dataReq.reload();
            window.dispatchEvent(new CustomEvent('lmsplus:auth-refresh'));
          }}
        />
      )}

      {deactivateTarget && (
        <ConfirmDialog
          title={
            deactivateTarget.is_active
              ? 'Vô hiệu hóa tài khoản người dùng?'
              : 'Mở khóa tài khoản người dùng?'
          }
          message={
            deactivateTarget.is_active
              ? `Tài khoản "${deactivateTarget.full_name}" (${deactivateTarget.email}) sẽ bị khóa đăng nhập và thu hồi toàn bộ phiên hiện tại, nhưng dữ liệu học tập/giảng dạy lịch sử vẫn được bảo toàn.`
              : `Tài khoản "${deactivateTarget.full_name}" (${deactivateTarget.email}) sẽ được kích hoạt trở lại để đăng nhập hệ thống.`
          }
          confirmLabel={deactivateTarget.is_active ? 'Vô hiệu hóa' : 'Mở khóa'}
          danger={Boolean(deactivateTarget.is_active)}
          onCancel={() => setDeactivateTarget(null)}
          onConfirm={async () => {
            try {
              if (deactivateTarget.is_active) {
                await teachingApi.deleteUser(deactivateTarget.id);
                toast({ tone: 'success', title: 'Đã vô hiệu hóa tài khoản' });
              } else {
                await teachingApi.updateUser(deactivateTarget.id, { is_active: true });
                toast({ tone: 'success', title: 'Đã mở khóa tài khoản' });
              }
              setDeactivateTarget(null);
              dataReq.reload();
              window.dispatchEvent(new CustomEvent('lmsplus:auth-refresh'));
            } catch (err) {
              toast({ tone: 'error', title: 'Không thể cập nhật trạng thái tài khoản', detail: errMsg(err) });
            }
          }}
        />
      )}
    </div>
  );
};
