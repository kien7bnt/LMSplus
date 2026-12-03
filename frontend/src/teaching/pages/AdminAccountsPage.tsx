import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getRoleDisplayName } from '../../components/elearning/AuthPage';
import { ManagedUserItem, RbacRoleInfo, teachingApi } from '../api';
import {
  Btn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Tone,
  errMsg,
  useAsync,
  useToast,
} from '../ui';
import { SearchableSelect, SelectOption } from '../components/SearchableSelect';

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

const PAGE_SIZE = 10;

export const AdminAccountsPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [deptFilter, setDeptFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'inactive'>('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name_asc' | 'code_asc'>('newest');
  const [page, setPage] = useState<number>(1);
  const [modalUser, setModalUser] = useState<null | 'new' | ManagedUserItem>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<ManagedUserItem | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [selectedRoles, setSelectedRoles] = useState<string[]>(['STUDENT']);
  const [departmentId, setDepartmentId] = useState<string>('');
  const [isActive, setIsActive] = useState(true);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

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
    setFullName('');
    setEmail('');
    setCode('');
    setSelectedRoles(['STUDENT']);
    setDepartmentId('');
    setIsActive(true);
    setPassword('');
    setFormErr(null);
    setModalUser('new');
  };

  const openEdit = (u: ManagedUserItem) => {
    const validKeys = new Set(assignableRoles.map((r) => r.key));
    const initialRoles = (u.roles || []).filter((r) => validKeys.has(r));
    const normalizedRoles = initialRoles.length > 0 ? initialRoles : ['STUDENT'];
    const isPureStudent = isPureStudentRoles(normalizedRoles);
    setFullName(u.full_name);
    setEmail(u.email);
    setCode(u.code);
    setSelectedRoles(normalizedRoles);
    setDepartmentId(isPureStudent ? '' : u.department_id || '');
    setIsActive(u.is_active);
    setPassword('');
    setFormErr(null);
    setModalUser(u);
  };

  const toggleFormRole = (targetRole: string) => {
    setSelectedRoles((prev) => {
      const exists = prev.includes(targetRole);
      if (exists) {
        if (prev.length <= 1) return prev;
        const next = prev.filter((r) => r !== targetRole);
        if (isPureStudentRoles(next)) setDepartmentId('');
        return next;
      }
      return [...prev, targetRole];
    });
  };

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (!fullName.trim() || !email.trim()) {
      setFormErr('Vui lòng nhập đầy đủ họ tên và email.');
      return;
    }
    if (selectedRoles.length === 0) {
      setFormErr('Vui lòng chọn ít nhất một vai trò cho tài khoản.');
      return;
    }
    setBusy(true);
    const isPureStudent = isPureStudentRoles(selectedRoles);
    const effectiveDept = isPureStudent ? null : (departmentId || null);
    try {
      if (modalUser === 'new') {
        if (password.length < 6) {
          setFormErr('Mật khẩu cần tối thiểu 6 ký tự.');
          setBusy(false);
          return;
        }
        await teachingApi.createUser({
          full_name: fullName.trim(),
          email: email.trim(),
          code: code.trim() || undefined,
          roles: selectedRoles,
          department_id: effectiveDept,
          password,
        });
        toast({ tone: 'success', title: 'Đã tạo tài khoản người dùng mới' });
      } else if (modalUser) {
        await teachingApi.updateUser(modalUser.id, {
          full_name: fullName.trim(),
          email: email.trim(),
          code: code.trim(),
          roles: selectedRoles,
          department_id: effectiveDept,
          is_active: isActive,
          password: password.trim() || undefined,
        });
        toast({ tone: 'success', title: 'Đã cập nhật thông tin & vai trò tài khoản' });
      }
      setModalUser(null);
      dataReq.reload();
    } catch (err) {
      setFormErr(errMsg(err));
    } finally {
      setBusy(false);
    }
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
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedItems = items.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const canManage = dataReq.data?.canManage ?? false;

  return (
    <div className="t-page">
      <PageHeader
        title="Tài khoản người dùng"
        subtitle="Quản trị tài khoản theo vai trò, đơn vị và trạng thái phiên đăng nhập."
        actions={
          <div className="t-actions">
            <Btn variant="secondary" onClick={() => navigate('/admin/roles')}>
              Vai trò &amp; Phân quyền
            </Btn>
            {canManage && (
              <Btn variant="primary" onClick={openCreate}>
                + Tạo tài khoản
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
                <Btn variant="primary" onClick={openCreate}>+ Tạo tài khoản</Btn>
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
                    <th>Trạng thái</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedItems.map((u) => {
                    const isProtectedAdmin = u.roles.includes('ADMIN') || u.roles.includes('SUPER_ADMIN');
                    return (
                      <tr key={u.id}>
                        <td>
                          <span className="t-code-pill tabular-nums">{u.code}</span>
                        </td>
                        <td><strong>{u.full_name}</strong></td>
                        <td style={{ overflowWrap: 'anywhere' }}>{u.email}</td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {u.roles.map((r) => (
                              <Tone key={r} tone={roleMetaMap.get(r)?.tone || 'neutral'}>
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
                        <td>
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
            </div>
            {items.length > PAGE_SIZE && (
              <Pagination page={safePage} pageSize={PAGE_SIZE} total={items.length} onChange={setPage} />
            )}
          </>
        )
      )}

      {modalUser && (
        <Modal
          title={modalUser === 'new' ? 'Tạo tài khoản mới' : 'Chỉnh sửa tài khoản & Quyền'}
          onClose={() => setModalUser(null)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setModalUser(null)} disabled={busy}>Hủy</Btn>
              <Btn variant="primary" onClick={submitForm} loading={busy}>Lưu thay đổi</Btn>
            </>
          }
        >
          <form onSubmit={submitForm} className="t-form-grid">
            <Field label="Họ và tên" required wide>
              <input className="t-input" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </Field>
            <Field label="Email đăng nhập" required wide>
              <input className="t-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Mã định danh" hint="Để trống nếu tạo mới để hệ thống tự cấp">
              <input className="t-input tabular-nums" value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
            <Field label="Vai trò người dùng" hint="Có thể chọn nhiều vai trò kiêm nhiệm (tối thiểu 1)" required wide asDiv>
              <div className="t-rbac-chip-grid" role="group" aria-label="Chọn vai trò cho tài khoản">
                {assignableRoles.map((r) => {
                  const checked = selectedRoles.includes(r.key);
                  return (
                    <label
                      key={r.key}
                      className={`t-rbac-role-check${checked ? ' is-checked' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFormRole(r.key)}
                      />
                      <span style={{ flex: 1, minWidth: 0 }}>{r.name}</span>
                      {r.is_custom && (
                        <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 500 }}>
                          Tùy biến
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </Field>
            {isPureStudentRoles(selectedRoles) ? (
              <div style={{ gridColumn: '1 / -1' }}>
                <p className="t-sub" style={{ margin: 0 }}>
                  Học viên được quản lý theo Lớp khóa học &amp; Lớp môn học, không gắn vào nhân sự bộ môn.
                </p>
              </div>
            ) : (
              <Field label="Đơn vị" wide>
                <select className="t-input" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                  <option value="">-- Không giới hạn / Chưa gắn đơn vị --</option>
                  {(dataReq.data?.departments || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {modalUser !== 'new' && (
              <Field label="Trạng thái hoạt động" wide>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44, cursor: 'pointer' }}>
                  <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
                  Tài khoản đang hoạt động (bỏ chọn để khóa và thu hồi JWT ngay)
                </label>
              </Field>
            )}
            <Field
              label={modalUser === 'new' ? 'Mật khẩu khởi tạo' : 'Đặt lại mật khẩu mới (tùy chọn)'}
              required={modalUser === 'new'}
              wide
            >
              <input
                className="t-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={modalUser === 'new' ? 'Tối thiểu 6 ký tự (8+ ở Production)' : 'Để trống nếu giữ nguyên mật khẩu hiện tại'}
              />
            </Field>
            {formErr && <p className="t-field__error t-field--wide" role="alert">{formErr}</p>}
          </form>
        </Modal>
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
            } catch (err) {
              toast({ tone: 'error', title: 'Không thể cập nhật trạng thái tài khoản', detail: errMsg(err) });
            }
          }}
        />
      )}
    </div>
  );
};
