import React, { useEffect, useMemo, useState } from 'react';
import { DepartmentItem, ManagedUserItem, teachingApi } from '../../api';
import { IconEye, IconEyeOff, IconRestore } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import { Btn, Field, Modal, errMsg, useToast } from '../../ui';

const DEFAULT_RESET_PASSWORD = '12345678';

export interface AssignableRoleOption {
  key: string;
  name: string;
  is_custom: boolean;
}

interface AccountFormModalProps {
  user: 'new' | ManagedUserItem;
  assignableRoles: AssignableRoleOption[];
  departments: DepartmentItem[];
  onClose: () => void;
  onSaved: () => void;
}

const isPureStudentRoles = (roles: string[]) => roles.length > 0 && roles.every((r) => r === 'STUDENT');

export const AccountFormModal: React.FC<AccountFormModalProps> = ({
  user,
  assignableRoles,
  departments,
  onClose,
  onSaved,
}) => {
  const toast = useToast();
  const isNew = user === 'new';

  const [code, setCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [selectedRoles, setSelectedRoles] = useState<string[]>(['STUDENT']);
  const [departmentId, setDepartmentId] = useState<string>('');
  const [isActive, setIsActive] = useState(true);
  const [password, setPassword] = useState('');
  const [passwordRevealed, setPasswordRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  useEffect(() => {
    if (user === 'new') {
      setCode('');
      setFullName('');
      setEmail('');
      setSelectedRoles(['STUDENT']);
      setDepartmentId('');
      setIsActive(true);
      setPassword('');
    } else {
      const validKeys = new Set(assignableRoles.map((r) => r.key));
      const initialRoles = (user.roles || []).filter((r) => validKeys.has(r));
      const normalizedRoles = initialRoles.length > 0 ? initialRoles : ['STUDENT'];
      const isPureStudent = isPureStudentRoles(normalizedRoles);
      setCode(user.code);
      setFullName(user.full_name);
      setEmail(user.email);
      setSelectedRoles(normalizedRoles);
      setDepartmentId(isPureStudent ? '' : user.department_id || '');
      setIsActive(user.is_active);
      setPassword('');
    }
    setPasswordRevealed(false);
    setFormErr(null);
  }, [user, assignableRoles]);

  const deptOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Không giới hạn / Chưa gắn đơn vị' },
      ...departments.map((d) => ({
        value: d.id,
        code: d.code,
        label: d.name,
      })),
    ],
    [departments]
  );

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

  const handleResetDefaultPassword = () => {
    setPassword(DEFAULT_RESET_PASSWORD);
    setPasswordRevealed(true);
    setFormErr(null);
    toast({
      tone: 'info',
      title: 'Đã điền mật khẩu mặc định',
      detail: `Mật khẩu được đặt về ${DEFAULT_RESET_PASSWORD}. Nhấn "Lưu thay đổi" để áp dụng.`,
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
      if (isNew) {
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
      } else {
        await teachingApi.updateUser(user.id, {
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
      onSaved();
    } catch (err) {
      setFormErr(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isNew ? 'Tạo tài khoản mới' : 'Chỉnh sửa tài khoản & Quyền'}
      onClose={onClose}
      width={600}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="account-modal-form" loading={busy}>
            {isNew ? 'Tạo tài khoản' : 'Lưu thay đổi'}
          </Btn>
        </>
      }
    >
      <form id="account-modal-form" onSubmit={submitForm} className="t-form-grid">
        <Field label="Mã định danh" hint="Để trống nếu tạo mới để hệ thống tự cấp">
          <input
            className="t-input tabular-nums"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="VD: GV001, SV202601..."
          />
        </Field>
        <Field label="Họ và tên" required>
          <input
            className="t-input"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="VD: Nguyễn Văn An"
            required
          />
        </Field>
        <Field label="Email đăng nhập" required wide>
          <input
            className="t-input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="VD: an.nv@lmsplus.edu.vn"
            required
          />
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
          <Field label="Đơn vị" wide asDiv>
            <SearchableSelect
              value={departmentId}
              onChange={setDepartmentId}
              options={deptOptions}
              placeholder="Chọn đơn vị trực thuộc..."
              searchPlaceholder="Tìm theo mã hoặc tên đơn vị..."
              ariaLabel="Đơn vị trực thuộc"
            />
          </Field>
        )}
        <Field
          label={isNew ? 'Mật khẩu khởi tạo' : 'Đặt lại mật khẩu mới (tùy chọn)'}
          required={isNew}
          wide
          asDiv
        >
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="t-password-input-wrap">
              <input
                className="t-input"
                type={passwordRevealed ? 'text' : 'password'}
                aria-label={isNew ? 'Mật khẩu khởi tạo' : 'Đặt lại mật khẩu mới'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  isNew
                    ? 'Nhập mật khẩu tối thiểu 6 ký tự (hoặc bấm Reset mật khẩu)'
                    : 'Để trống nếu giữ nguyên mật khẩu hiện tại'
                }
              />
              <button
                type="button"
                className="t-password-toggle"
                onClick={() => setPasswordRevealed((v) => !v)}
                aria-label={passwordRevealed ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                title={passwordRevealed ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                disabled={busy}
              >
                {passwordRevealed ? <IconEyeOff size={16} /> : <IconEye size={16} />}
              </button>
            </div>
            <Btn
              variant="secondary"
              icon={<IconRestore size={15} />}
              onClick={handleResetDefaultPassword}
              disabled={busy}
            >
              Reset mật khẩu
            </Btn>
          </div>
        </Field>
         {!isNew && (
          <Field label="Trạng thái hoạt động" wide asDiv>
            <div className="t-switch-row" onClick={() => !busy && setIsActive((v) => !v)}>
              <button
                type="button"
                role="switch"
                aria-checked={isActive}
                aria-label="Trạng thái hoạt động tài khoản"
                disabled={busy}
                className={`t-switch${isActive ? ' is-on' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsActive((v) => !v);
                }}
              >
                <span className="t-switch__thumb" />
              </button>
              <span className="t-switch__label">
                {isActive
                  ? 'Tài khoản đang hoạt động (tắt để khóa)'
                  : 'Tài khoản đang bị khóa (bật để cho phép đăng nhập lại)'}
              </span>
            </div>
          </Field>
        )}
        {formErr && <p className="t-field__error t-field--wide" role="alert">{formErr}</p>}
      </form>
    </Modal>
  );
};
