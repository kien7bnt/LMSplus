import React, { useEffect, useMemo, useState } from 'react';
import { DepartmentItem, ManagedUserItem, teachingApi } from '../../api';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import { Btn, Field, Modal, errMsg, useToast } from '../../ui';

export type DepartmentOrgType = DepartmentItem['org_type'];

export const ORG_TYPE_OPTIONS: SelectOption[] = [
  { value: 'ORGANIZATION', label: 'Đơn vị chủ quản' },
  { value: 'FACULTY', label: 'Khoa chuyên môn' },
  { value: 'DEPARTMENT', label: 'Bộ môn / Tổ chuyên môn' },
  { value: 'CENTER', label: 'Trung tâm đào tạo' },
];

const STATUS_FORM_OPTIONS: SelectOption[] = [
  { value: 'active', label: 'Hoạt động' },
  { value: 'inactive', label: 'Không hoạt động' },
];

const DEFAULT_ROLE_LABELS: Record<string, string> = {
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

interface DepartmentFormModalProps {
  department: 'new' | DepartmentItem;
  departments: DepartmentItem[];
  headCandidates: ManagedUserItem[];
  roleLabels?: Record<string, string>;
  onClose: () => void;
  onSaved: (createdId?: string) => void;
}

export const DepartmentFormModal: React.FC<DepartmentFormModalProps> = ({
  department,
  departments,
  headCandidates,
  roleLabels,
  onClose,
  onSaved,
}) => {
  const toast = useToast();
  const isNew = department === 'new';

  const [code, setCode] = useState(isNew ? '' : department.code);
  const [name, setName] = useState(isNew ? '' : department.name);
  const [orgType, setOrgType] = useState<DepartmentOrgType>(isNew ? 'DEPARTMENT' : department.org_type);
  const [headUserId, setHeadUserId] = useState<string>(isNew ? '' : department.head_user_id || '');
  const [description, setDescription] = useState(isNew ? '' : department.description || '');
  const [isActive, setIsActive] = useState(isNew ? true : Boolean(department.is_active));
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  useEffect(() => {
    if (department === 'new') {
      setCode('');
      setName('');
      setOrgType('DEPARTMENT');
      setHeadUserId('');
      setDescription('');
      setIsActive(true);
    } else {
      setCode(department.code);
      setName(department.name);
      setOrgType(department.org_type);
      setHeadUserId(department.head_user_id || '');
      setDescription(department.description || '');
      setIsActive(Boolean(department.is_active));
    }
    setFormErr(null);
  }, [department]);

  const deptNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of departments) m.set(d.id, d.name);
    return m;
  }, [departments]);

  const headOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Chưa bổ nhiệm' },
      ...headCandidates.map((u) => {
        const primaryMem = (u.memberships || []).find((m) => m.membership_type === 'PRIMARY') || u.memberships?.[0];
        const deptName =
          (u.department_id ? deptNameById.get(u.department_id) : '') ||
          primaryMem?.department_name ||
          (primaryMem?.department_id ? deptNameById.get(primaryMem.department_id) : '') ||
          '';
        const roleText = (u.roles || [])
          .map((r) => roleLabels?.[r] || DEFAULT_ROLE_LABELS[r] || '')
          .filter(Boolean)
          .join(', ');
        const metaText = [roleText, deptName].filter(Boolean).join(' - ');
        return {
          value: u.id,
          code: u.code,
          label: u.full_name,
          meta: metaText || undefined,
          searchText: `${u.code || ''} ${u.full_name} ${roleText} ${deptName}`,
        };
      }),
    ],
    [headCandidates, deptNameById, roleLabels]
  );

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedCode = code.trim().toUpperCase();
    if (!normalizedCode) {
      setFormErr('Vui lòng nhập mã đơn vị.');
      return;
    }
    const editingId = !isNew ? department.id : null;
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
      if (isNew) {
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
        onSaved(created.id);
      } else {
        await teachingApi.updateDepartment(department.id, {
          code: normalizedCode,
          name: name.trim(),
          org_type: orgType,
          parent_id: null,
          head_user_id: headUserId || null,
          description: description.trim(),
          is_active: isActive,
        });
        toast({ tone: 'success', title: `Đã cập nhật đơn vị "${name.trim()}"` });
        onSaved();
      }
    } catch (ex) {
      setFormErr(errMsg(ex));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isNew ? 'Thêm Đơn vị mới' : `Cập nhật ${department.name}`}
      onClose={onClose}
      width={660}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="dept-modal-form" loading={busy}>
            {isNew ? 'Tạo đơn vị' : 'Lưu thay đổi'}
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
        <Field label="Tên đơn vị" required>
          <input
            className="t-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="VD: Khoa Công nghệ Thông tin"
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
        <Field label="Trưởng đơn vị" wide asDiv>
          <SearchableSelect
            value={headUserId}
            onChange={setHeadUserId}
            options={headOptions}
            placeholder="Chọn trưởng đơn vị..."
            searchPlaceholder="Tìm theo mã, họ tên, vai trò hoặc đơn vị..."
            ariaLabel="Trưởng đơn vị"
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
  );
};
