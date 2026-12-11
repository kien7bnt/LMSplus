import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RbacRoleInfo, teachingApi } from '../../api';
import { Btn,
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
  useUnsavedWarning, UiSelect } from '../../ui';
import { IconPlus } from '../../components/Icons';

const SAME_SET = (a: Set<string>, b: string[]) => {
  if (a.size !== b.length) return false;
  for (const k of b) {
    if (!a.has(k)) return false;
  }
  return true;
};

const TONE_OPTIONS: Array<{ value: RbacRoleInfo['tone']; label: string }> = [
  { value: 'info', label: 'Xanh dương (Chuyên môn)' },
  { value: 'success', label: 'Xanh lá (Giảng dạy)' },
  { value: 'warning', label: 'Vàng cam (Hỗ trợ / Điều phối)' },
  { value: 'danger', label: 'Đỏ (Quản trị cấp cao)' },
  { value: 'neutral', label: 'Trung tính (Mặc định)' },
];

export const RbacRolesPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const matrixReq = useAsync(() => teachingApi.getRbacRoles(), []);

  const [selectedKey, setSelectedKey] = useState<string>('');
  const [draftPerms, setDraftPerms] = useState<Set<string>>(new Set());
  const [permQuery, setPermQuery] = useState('');
  const [saving, setSaving] = useState(false);

  // Modal tạo / sửa vai trò tùy biến
  const [roleModal, setRoleModal] = useState<null | 'new' | RbacRoleInfo>(null);
  const [roleName, setRoleName] = useState('');
  const [roleSummary, setRoleSummary] = useState('');
  const [roleScopeLabel, setRoleScopeLabel] = useState('Theo phạm vi được phân công');
  const [roleBaseKey, setRoleBaseKey] = useState('');
  const [roleTone, setRoleTone] = useState<RbacRoleInfo['tone']>('info');
  const [roleModalBusy, setRoleModalBusy] = useState(false);
  const [roleModalErr, setRoleModalErr] = useState<string | null>(null);

  // Confirm xóa vai trò tùy biến
  const [deleteTarget, setDeleteTarget] = useState<RbacRoleInfo | null>(null);

  const roles = matrixReq.data?.roles || [];
  const groups = matrixReq.data?.permission_groups || [];
  const baseTemplates = matrixReq.data?.base_templates || [];
  const canManage = matrixReq.data?.capabilities?.can_manage ?? false;

  const systemRoles = useMemo(() => roles.filter((r) => !r.is_custom), [roles]);
  const customRoles = useMemo(() => roles.filter((r) => r.is_custom), [roles]);

  const totalPermissions = useMemo(
    () => groups.reduce((acc, g) => acc + g.permissions.length, 0),
    [groups]
  );

  useEffect(() => {
    if (!roles.length) return;
    if (!selectedKey || !roles.some((r) => r.key === selectedKey)) {
      const initial = roles.find((r) => r.key === 'INSTRUCTOR') || roles[0];
      setSelectedKey(initial.key);
      setDraftPerms(new Set(initial.permissions));
    }
  }, [roles, selectedKey]);

  const selectedRole: RbacRoleInfo | null = useMemo(
    () => roles.find((r) => r.key === selectedKey) || null,
    [roles, selectedKey]
  );

  const selectRole = (role: RbacRoleInfo) => {
    setSelectedKey(role.key);
    setDraftPerms(new Set(role.permissions));
  };

  const isDirty = selectedRole ? !SAME_SET(draftPerms, selectedRole.permissions) : false;
  useUnsavedWarning(isDirty);

  const canEditSelected = Boolean(canManage && selectedRole?.can_edit);

  const togglePermission = (permKey: string) => {
    if (!selectedRole || !canEditSelected) return;
    if (selectedRole.locked_permissions.includes(permKey)) return;
    setDraftPerms((prev) => {
      const next = new Set(prev);
      if (next.has(permKey)) next.delete(permKey);
      else next.add(permKey);
      return next;
    });
  };

  const toggleGroupAll = (groupPermKeys: string[], grantAll: boolean) => {
    if (!selectedRole || !canEditSelected) return;
    setDraftPerms((prev) => {
      const next = new Set(prev);
      for (const pk of groupPermKeys) {
        if (grantAll) next.add(pk);
        else if (!selectedRole.locked_permissions.includes(pk)) next.delete(pk);
      }
      return next;
    });
  };

  const handleRestoreDefaults = () => {
    if (!selectedRole || !canEditSelected) return;
    setDraftPerms(new Set(selectedRole.default_permissions));
  };

  const handleDiscard = () => {
    if (!selectedRole) return;
    setDraftPerms(new Set(selectedRole.permissions));
  };

  const handleSave = async () => {
    if (!selectedRole || !canEditSelected || saving) return;
    setSaving(true);
    try {
      const res = await teachingApi.updateRolePermissions(selectedRole.key, [...draftPerms]);
      matrixReq.setData((prev) =>
        prev
          ? {
              ...prev,
              roles: prev.roles.map((r) => (r.key === res.role.key ? res.role : r)),
            }
          : prev
      );
      setDraftPerms(new Set(res.role.permissions));
      window.dispatchEvent(new CustomEvent('lmsplus:auth-refresh'));
      toast({
        tone: 'success',
        title: `Đã lưu phân quyền cho vai trò ${res.role.name}`,
      });
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể lưu phân quyền', detail: errMsg(err) });
    } finally {
      setSaving(false);
    }
  };

  const openCreateRoleModal = () => {
    setRoleName('');
    setRoleSummary('');
    setRoleScopeLabel('Theo phạm vi được phân công');
    setRoleBaseKey('INSTRUCTOR');
    setRoleTone('info');
    setRoleModalErr(null);
    setRoleModal('new');
  };

  const openEditRoleModal = (role: RbacRoleInfo) => {
    setRoleName(role.name);
    setRoleSummary(role.summary);
    setRoleScopeLabel(role.data_scope_label);
    setRoleBaseKey(role.base_role_key || '');
    setRoleTone(role.tone);
    setRoleModalErr(null);
    setRoleModal(role);
  };

  const handleBaseTemplateChange = (nextBase: string) => {
    setRoleBaseKey(nextBase);
    if (roleModal === 'new') {
      const tpl = baseTemplates.find((t) => t.key === nextBase);
      if (tpl) {
        setRoleScopeLabel(tpl.data_scope_label);
      } else {
        setRoleScopeLabel('Theo phạm vi được phân công');
      }
    }
  };

  const submitRoleModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (roleModalBusy) return;
    setRoleModalErr(null);
    if (!roleName.trim() || roleName.trim().length < 2) {
      setRoleModalErr('Tên vai trò cần tối thiểu 2 ký tự.');
      return;
    }
    setRoleModalBusy(true);
    try {
      if (roleModal === 'new') {
        const res = await teachingApi.createCustomRole({
          name: roleName.trim(),
          summary: roleSummary.trim(),
          data_scope_label: roleScopeLabel.trim() || 'Theo phạm vi được phân công',
          base_role_key: roleBaseKey || null,
          tone: roleTone,
        });
        matrixReq.setData((prev) =>
          prev ? { ...prev, roles: [...prev.roles, res.role] } : prev
        );
        setSelectedKey(res.role.key);
        setDraftPerms(new Set(res.role.permissions));
        setRoleModal(null);
        toast({
          tone: 'success',
          title: `Đã tạo vai trò tùy biến "${res.role.name}"`,
          detail: 'Bạn có thể điều chỉnh chi tiết từng quyền ở bảng bên phải.',
        });
      } else if (roleModal) {
        const res = await teachingApi.updateCustomRole(roleModal.key, {
          name: roleName.trim(),
          summary: roleSummary.trim(),
          data_scope_label: roleScopeLabel.trim() || 'Theo phạm vi được phân công',
          base_role_key: roleBaseKey || null,
          tone: roleTone,
        });
        matrixReq.setData((prev) =>
          prev
            ? {
                ...prev,
                roles: prev.roles.map((r) => (r.key === res.role.key ? res.role : r)),
              }
            : prev
        );
        setRoleModal(null);
        toast({ tone: 'success', title: `Đã cập nhật vai trò "${res.role.name}"` });
      }
    } catch (err) {
      setRoleModalErr(errMsg(err));
    } finally {
      setRoleModalBusy(false);
    }
  };

  const confirmDeleteRole = async () => {
    if (!deleteTarget) return;
    try {
      await teachingApi.deleteCustomRole(deleteTarget.key);
      const deletedName = deleteTarget.name;
      const deletedKey = deleteTarget.key;
      setDeleteTarget(null);
      matrixReq.setData((prev) => {
        if (!prev) return prev;
        const remaining = prev.roles.filter((r) => r.key !== deletedKey);
        if (selectedKey === deletedKey && remaining.length > 0) {
          setSelectedKey(remaining[0].key);
          setDraftPerms(new Set(remaining[0].permissions));
        }
        return { ...prev, roles: remaining };
      });
      toast({ tone: 'info', title: `Đã xóa vai trò tùy biến "${deletedName}"` });
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể xóa vai trò', detail: errMsg(err) });
      setDeleteTarget(null);
    }
  };

  const filteredGroups = useMemo(() => {
    const q = permQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        permissions: g.permissions.filter(
          (p) =>
            p.label.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q) ||
            g.label.toLowerCase().includes(q)
        ),
      }))
      .filter((g) => g.permissions.length > 0);
  }, [groups, permQuery]);

  if (matrixReq.loading) return <Loading rows={6} />;
  if (matrixReq.error) return <ErrorState error={matrixReq.error} onRetry={matrixReq.reload} />;

  const renderRoleListItem = (role: RbacRoleInfo) => {
    const active = selectedRole?.key === role.key;
    const enabledCount = active ? draftPerms.size : role.permissions.length;
    return (
      <button
        key={role.key}
        type="button"
        role="tab"
        aria-selected={active}
        className={`t-rbac-role-item${active ? ' is-active' : ''}`}
        onClick={() => selectRole(role)}
      >
        <span className="t-rbac-role-item__head">
          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span>{role.name}</span>
            {role.is_custom && (
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
                · Tùy biến
              </span>
            )}
          </strong>
          <Tone tone={role.tone}>{`${role.active_user_count} đang hoạt động`}</Tone>
        </span>
        <span className="t-rbac-role-item__meta">
          <span>{role.data_scope_label}</span>
          <span className="tabular-nums">{`${enabledCount}/${totalPermissions} quyền`}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="t-page">
      <PageHeader
        title="Vai trò & Phân quyền"
        actions={
          <div className="t-actions">
            <Btn variant="secondary" onClick={() => navigate('/admin/accounts')}>
              Quản lý tài khoản người dùng
            </Btn>
            {canManage && (
              <Btn variant="primary" onClick={openCreateRoleModal} icon={<IconPlus size={16} />}>
                Tạo vai trò tùy biến
              </Btn>
            )}
          </div>
        }
      />

      <div className="t-stats" style={{ marginBottom: 20 }}>
        <StatCard label="Vai trò mặc định" value={systemRoles.length} hint="Nhóm người dùng chuẩn" />
        <StatCard
          label="Vai trò tùy biến"
          value={customRoles.length}
          hint="Tạo thêm theo nhu cầu đơn vị"
          tone={customRoles.length > 0 ? 'success' : 'default'}
        />
        <StatCard
          label="Quyền đang bật"
          value={selectedRole ? `${draftPerms.size}/${totalPermissions}` : '0'}
          hint={selectedRole ? selectedRole.name : 'Chưa chọn vai trò'}
          tone={isDirty ? 'warning' : 'success'}
        />
      </div>

      {roles.length === 0 ? (
        <EmptyState title="Chưa có dữ liệu vai trò" text="Không tải được cấu hình vai trò từ máy chủ." />
      ) : (
        <div className="t-rbac-layout">
          <Card title="Danh sách vai trò">
            <div className="t-rbac-role-list" role="tablist" aria-label="Danh sách vai trò người dùng">
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', padding: '2px 2px 0' }}>
                Vai trò mặc định ({systemRoles.length})
              </div>
              {systemRoles.map(renderRoleListItem)}

              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  padding: '10px 2px 0',
                  borderTop: '1px solid var(--border-subtle)',
                  marginTop: 6,
                }}
              >
                Vai trò tùy biến ({customRoles.length})
              </div>
              {customRoles.length === 0 ? (
                <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                  Chưa có vai trò tùy biến nào.
                </p>
              ) : (
                customRoles.map(renderRoleListItem)
              )}
            </div>
          </Card>

          {selectedRole && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
              <Card
                title={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>{selectedRole.name}</span>
                    {selectedRole.is_custom && <Tone tone="info">Tùy biến</Tone>}
                    <Tone tone={selectedRole.tone}>{selectedRole.data_scope_label}</Tone>
                    {isDirty && <Tone tone="warning">Có thay đổi chưa lưu</Tone>}
                  </span>
                }
                actions={
                  canEditSelected ? (
                    <div className="t-actions" style={{ flexWrap: 'wrap' }}>
                      {selectedRole.is_custom && (
                        <>
                          <Btn variant="secondary" small onClick={() => openEditRoleModal(selectedRole)} disabled={saving}>
                            Sửa thông tin
                          </Btn>
                          <Btn
                            variant="danger"
                            small
                            disabled={saving || !selectedRole.can_delete}
                            title={
                              selectedRole.can_delete
                                ? 'Xóa vai trò tùy biến này'
                                : `Không thể xóa vì đang có ${selectedRole.user_count} tài khoản sử dụng`
                            }
                            onClick={() => setDeleteTarget(selectedRole)}
                          >
                            Xóa
                          </Btn>
                        </>
                      )}
                      <Btn variant="ghost" small onClick={handleRestoreDefaults} disabled={saving}>
                        Khôi phục mặc định
                      </Btn>
                      {isDirty && (
                        <Btn variant="secondary" small onClick={handleDiscard} disabled={saving}>
                          Hủy thay đổi
                        </Btn>
                      )}
                      <Btn
                        variant="primary"
                        loading={saving}
                        disabled={!isDirty}
                        onClick={handleSave}
                      >
                        Lưu phân quyền
                      </Btn>
                    </div>
                  ) : (
                    <Tone tone="neutral">Chế độ xem</Tone>
                  )
                }
              >
                <p style={{ margin: '0 0 12px', color: 'var(--text-secondary)', fontSize: 14, maxWidth: '72ch' }}>
                  {selectedRole.summary}
                </p>

                {selectedRole.is_custom && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    <Tone tone="neutral">
                      {`Khung kế thừa: ${selectedRole.base_role_name}`}
                    </Tone>
                    {selectedRole.user_count > 0 && (
                      <Tone tone="warning">
                        {`Đang gán cho ${selectedRole.user_count} tài khoản — cần gỡ khỏi tài khoản trước khi xóa`}
                      </Tone>
                    )}
                  </div>
                )}

                {!canEditSelected && (
                  <div className="t-rbac-notice" style={{ marginBottom: 14 }}>
                    {!canManage
                      ? 'Bạn đang xem ở chế độ chỉ đọc. Chỉ Quản trị hệ thống mới được thay đổi ma trận quyền hạn.'
                      : 'Chỉ Quản trị tối cao mới được chỉnh sửa cấu hình quyền của vai trò Quản trị tối cao.'}
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: '1 1 260px', maxWidth: 420 }}>
                    <SearchInput
                      value={permQuery}
                      onChange={setPermQuery}
                      placeholder="Tìm theo tên quyền hoặc nhóm chức năng…"
                      label="Tìm kiếm quyền hạn"
                    />
                  </div>
                  <span className="tabular-nums" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    {`${selectedRole.user_count} tài khoản được gán vai trò này`}
                  </span>
                </div>
              </Card>

              <div className="t-rbac-perm-groups">
                {filteredGroups.length === 0 ? (
                  <Card>
                    <EmptyState
                      title="Không tìm thấy quyền phù hợp"
                      text="Thử xóa hoặc thay đổi từ khóa tìm kiếm."
                    />
                  </Card>
                ) : (
                  filteredGroups.map((group) => {
                    const groupKeys = group.permissions.map((p) => p.key);
                    const grantedInGroup = groupKeys.filter((k) => draftPerms.has(k)).length;
                    const allChecked = grantedInGroup === groupKeys.length;
                    return (
                      <Card
                        key={group.key}
                        padded={false}
                        title={
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <span>{group.label}</span>
                            <Tone tone="neutral">{`${grantedInGroup}/${groupKeys.length}`}</Tone>
                          </span>
                        }
                        actions={
                          canEditSelected ? (
                            <Btn
                              variant="ghost"
                              small
                              onClick={() => toggleGroupAll(groupKeys, !allChecked)}
                            >
                              {allChecked ? 'Bỏ chọn nhóm' : 'Chọn cả nhóm'}
                            </Btn>
                          ) : null
                        }
                      >
                        <div style={{ padding: '0 var(--card-pad, 24px) 12px', color: 'var(--text-secondary)', fontSize: 13 }}>
                          {group.description}
                        </div>
                        <div>
                          {group.permissions.map((perm) => {
                            const checked = draftPerms.has(perm.key);
                            const isLocked = selectedRole.locked_permissions.includes(perm.key);
                            const disabled = !canEditSelected || isLocked;
                            return (
                              <div key={perm.key} className="t-rbac-perm-row">
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                    <strong style={{ fontSize: 14 }}>{perm.label}</strong>
                                    {isLocked && <Tone tone="info">Mặc định bắt buộc</Tone>}
                                  </div>
                                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                                    {perm.description}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={checked}
                                  aria-label={perm.label}
                                  title={
                                    isLocked
                                      ? 'Quyền cốt lõi mặc định, không thể tắt cho vai trò này'
                                      : checked
                                        ? 'Đang bật — nhấn để tắt'
                                        : 'Đang tắt — nhấn để bật'
                                  }
                                  disabled={disabled}
                                  className="t-rbac-switch"
                                  onClick={() => togglePermission(perm.key)}
                                >
                                  <span className="t-rbac-switch__track">
                                    <span className="t-rbac-switch__thumb" />
                                  </span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {roleModal && (
        <Modal
          title={roleModal === 'new' ? 'Tạo vai trò tùy biến mới' : `Cập nhật vai trò: ${roleModal.name}`}
          onClose={() => setRoleModal(null)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setRoleModal(null)} disabled={roleModalBusy}>
                Hủy
              </Btn>
              <Btn variant="primary" loading={roleModalBusy} onClick={submitRoleModal}>
                {roleModal === 'new' ? 'Tạo vai trò' : 'Lưu thay đổi'}
              </Btn>
            </>
          }
        >
          <form onSubmit={submitRoleModal} className="t-form-grid">
            <Field label="Tên vai trò" required wide>
              <input
                className="t-input"
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="VD: Chuyên viên Khảo thí, Điều phối Thực hành…"
                autoFocus
              />
            </Field>
            <Field
              label="Nhóm vai trò nền"
              hint="Xác định cổng truy cập và tập quyền khởi tạo ban đầu"
              wide
            >
              <UiSelect
                className="t-input"
                value={roleBaseKey}
                onChange={(e) => handleBaseTemplateChange(e.target.value)}
              >
                <option value="">Tự cấu hình độc lập (không kế thừa)</option>
                {baseTemplates.map((tpl) => (
                  <option key={tpl.key} value={tpl.key}>
                    {`Kế thừa khung: ${tpl.name}`}
                  </option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Phạm vi dữ liệu">
              <input
                className="t-input"
                value={roleScopeLabel}
                onChange={(e) => setRoleScopeLabel(e.target.value)}
                placeholder="VD: Khoa / Bộ môn phụ trách"
              />
            </Field>
            <Field label="Màu nhãn hiển thị">
              <UiSelect
                className="t-input"
                value={roleTone}
                onChange={(e) => setRoleTone(e.target.value as RbacRoleInfo['tone'])}
              >
                {TONE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Mô tả vai trò" wide>
              <textarea
                className="t-input"
                rows={3}
                value={roleSummary}
                onChange={(e) => setRoleSummary(e.target.value)}
                placeholder="Mô tả ngắn gọn trách nhiệm và công việc của vai trò này…"
              />
            </Field>
            {roleModalErr && (
              <p className="t-field__error" style={{ gridColumn: '1 / -1' }}>
                {roleModalErr}
              </p>
            )}
          </form>
        </Modal>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Xóa vai trò tùy biến "${deleteTarget.name}"?`}
          message="Toàn bộ cấu hình phân quyền của vai trò tùy biến này sẽ bị xóa vĩnh viễn."
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDeleteRole}
        />
      )}
    </div>
  );
};
