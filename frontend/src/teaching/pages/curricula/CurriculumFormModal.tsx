import React, { useState } from 'react';
import { CurriculumItem, masterApi } from '../../api';
import { Btn, Field, Modal, errMsg, label, useToast } from '../../ui';

export type EditableCurriculum = Pick<
  CurriculumItem,
  'id' | 'code' | 'title' | 'version' | 'description' | 'lifecycle_status' | 'effective_date'
>;

export const CurriculumFormModal: React.FC<{
  curr?: EditableCurriculum | null;
  onClose: () => void;
  onSaved: (saved: CurriculumItem) => void;
}> = ({ curr, onClose, onSaved }) => {
  const isEdit = Boolean(curr);
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });

  const [code, setCode] = useState(curr?.code || '');
  const [title, setTitle] = useState(curr?.title || '');
  const [version, setVersion] = useState(curr?.version || '1.0');
  const [effectiveDate, setEffectiveDate] = useState(curr?.effective_date || '');
  const [description, setDescription] = useState(curr?.description || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const formId = isEdit ? 'curr-edit-form' : 'curr-create-form';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (isEdit && curr) {
        const updated = await masterApi.updateCurriculum(curr.id, {
          title: title.trim(),
          version: version.trim(),
          effective_date: effectiveDate || undefined,
          description: description.trim(),
        });
        onSaved(updated);
      } else {
        const created = await masterApi.createCurriculum({
          code: code.trim(),
          title: title.trim(),
          version: version.trim() || '1.0',
          effective_date: effectiveDate || undefined,
          description: description.trim(),
        });
        onSaved(created);
      }
    } catch (ex) {
      const msg = errMsg(ex);
      setErr(msg);
      push(isEdit ? 'Không cập nhật được khung chương trình' : 'Không tạo được khung chương trình', msg, 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isEdit ? 'Chỉnh sửa khung chương trình' : 'Tạo khung chương trình mới'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form={formId} loading={busy}>
            {isEdit ? 'Lưu thay đổi' : 'Lưu khung chương trình'}
          </Btn>
        </>
      }
    >
      <form id={formId} className="t-form-grid" onSubmit={submit}>
        <Field label="Mã khung chương trình" required={!isEdit}>
          <input
            className="t-input"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Ví dụ: CT-CNTT-2026"
            required={!isEdit}
            disabled={isEdit}
            maxLength={40}
          />
        </Field>
        <Field label="Phiên bản">
          <input
            className="t-input"
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            placeholder="Ví dụ: 1.0 hoặc 2026.1"
            maxLength={32}
          />
        </Field>
        <Field label="Tên khung chương trình" required wide>
          <input
            className="t-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Nhập tên khung chương trình đào tạo..."
            required
            maxLength={200}
          />
        </Field>
        <Field label="Ngày hiệu lực">
          <input
            type="date"
            className="t-input"
            value={effectiveDate}
            onChange={(e) => setEffectiveDate(e.target.value)}
          />
        </Field>
        <Field
          label="Trạng thái"
          hint={isEdit ? undefined : 'Cần gửi duyệt và ban hành trước khi mở lớp'}
        >
          <input
            className="t-input"
            value={label('lifecycleStatus', curr?.lifecycle_status || 'DRAFT')}
            disabled
          />
        </Field>
        <Field label="Mô tả tổng quan" wide>
          <textarea
            className="t-input"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Nhập mô tả mục tiêu, đối tượng và phạm vi áp dụng của khung chương trình..."
            maxLength={2000}
          />
        </Field>
        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};
