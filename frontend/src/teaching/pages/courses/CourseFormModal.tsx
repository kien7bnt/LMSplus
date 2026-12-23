import React, { useEffect, useMemo, useState } from 'react';
import { Course, CourseStatus, DepartmentItem, teachingApi } from '../../api';
import { IconX } from '../../components/Icons';
import { MultiSearchSelect, SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import { Btn, Field, errMsg, lockBodyScroll, unlockBodyScroll, useToast } from '../../ui';
import { ApiHttpError } from '../../../api/elearningClient';

type FormState = {
  code: string;
  title: string;
  department_id: string;
  co_teaching_department_ids: string[];
  author_instructor_ids: string[];
  status: CourseStatus;
  description: string;
  objectives: string;
  target_audience: string;
};

const fromCourse = (c?: Partial<Course>): FormState => {
  const initialAuthors =
    Array.isArray(c?.author_instructor_ids) && c.author_instructor_ids.length > 0
      ? c.author_instructor_ids
      : c?.instructor_id
        ? [c.instructor_id]
        : [];
  return {
    code: c?.code || '',
    title: c?.title || '',
    department_id: c?.owner_department_id || c?.department_id || '',
    co_teaching_department_ids: Array.isArray(c?.co_teaching_department_ids) ? c.co_teaching_department_ids : [],
    author_instructor_ids: initialAuthors,
    status: (c?.status || 'DRAFT') as CourseStatus,
    description: c?.description || '',
    objectives: c?.objectives || '',
    target_audience: c?.target_audience || '',
  };
};

const CREATE_STATUS_OPTIONS: SelectOption[] = [
  { value: 'DRAFT', label: 'Bản nháp', sublabel: 'Chưa công bố cho học viên' },
  { value: 'PUBLISHED', label: 'Đã xuất bản', sublabel: 'Sẵn sàng đưa vào lớp học' },
];

const EDIT_STATUS_OPTIONS: SelectOption[] = [
  { value: 'DRAFT', label: 'Bản nháp', sublabel: 'Chưa công bố cho học viên' },
  { value: 'PUBLISHED', label: 'Đã xuất bản', sublabel: 'Sẵn sàng đưa vào lớp học' },
  { value: 'INACTIVE', label: 'Ngừng hoạt động', sublabel: 'Học viên không truy cập được và không liên kết lớp mới' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ', sublabel: 'Ẩn khỏi danh sách mặc định, giữ nguyên dữ liệu' },
];

/** Biểu mẫu tạo / chỉnh sửa môn học gọn 1 bước, hỗ trợ chọn nhiều khoa phối hợp và nhiều giảng viên biên soạn. */
export const CourseFormModal: React.FC<{
  course?: Course;
  canPickInstructor: boolean;
  onClose: () => void;
  onSaved: (c: Course, action: 'continue' | 'close') => void;
}> = ({ course, canPickInstructor, onClose, onSaved }) => {
  const editing = Boolean(course);
  const [f, setF] = useState<FormState>(fromCourse(course));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyAction, setBusyAction] = useState<'continue' | 'close' | null>(null);
  const [instructors, setInstructors] = useState<
    Array<{ id: string; full_name: string; code: string; department_id?: string | null; department_name?: string | null }>
  >([]);
  const [depts, setDepts] = useState<DepartmentItem[]>([]);
  const toast = useToast();

  useEffect(() => {
    setF(fromCourse(course));
    setErrors({});
  }, [course]);

  useEffect(() => {
    if (canPickInstructor) {
      teachingApi.users('INSTRUCTOR').then((r) => setInstructors(r.items || [])).catch(() => setInstructors([]));
    }
    teachingApi.listDepartments().then((r) => setDepts(r.items || [])).catch(() => setDepts([]));
  }, [canPickInstructor]);

  const deptOptions = useMemo<SelectOption[]>(
    () => depts.map((d) => ({ value: d.id, code: d.code, label: d.name })),
    [depts]
  );

  const coDeptOptions = useMemo<SelectOption[]>(
    () => depts.filter((d) => d.id !== f.department_id).map((d) => ({ value: d.id, code: d.code, label: d.name })),
    [depts, f.department_id]
  );

  const deptNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of depts) m.set(d.id, d.name);
    return m;
  }, [depts]);

  const instructorOptions = useMemo<SelectOption[]>(
    () =>
      instructors.map((u) => {
        const deptName = u.department_name || (u.department_id ? deptNameById.get(u.department_id) : '') || '';
        return {
          value: u.id,
          code: u.code,
          label: u.full_name,
          meta: deptName || undefined,
          searchText: `${u.code || ''} ${u.full_name} ${deptName}`,
        };
      }),
    [instructors, deptNameById]
  );

  const validate = () => {
    const e: Record<string, string> = {};
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/.test(f.code.trim())) {
      e.code = 'Mã môn học gồm 2–40 ký tự: chữ, số, dấu chấm hoặc gạch ngang.';
    }
    if (f.title.trim().length < 3) {
      e.title = 'Tên môn học cần tối thiểu 3 ký tự.';
    }
    if (canPickInstructor && f.author_instructor_ids.length === 0) {
      e.instructor_id = 'Vui lòng chọn ít nhất 1 giảng viên phụ trách biên soạn.';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = async (action: 'continue' | 'close') => {
    if (!validate()) return;
    setBusyAction(action);
    try {
      const cleanCoDepts = f.co_teaching_department_ids.filter((id) => id && id !== f.department_id);
      const payload: Record<string, unknown> = {
        code: f.code.trim().toUpperCase(),
        title: f.title.trim(),
        description: f.description.trim(),
        ...(course?.objectives ? { objectives: course.objectives } : {}),
        target_audience: f.target_audience.trim(),
        co_teaching_department_ids: cleanCoDepts,
      };
      if (f.department_id) payload.department_id = f.department_id;
      if (canPickInstructor && f.author_instructor_ids.length > 0) {
        payload.instructor_id = f.author_instructor_ids[0];
        payload.author_instructor_ids = f.author_instructor_ids;
      }
      payload.status = f.status;

      const saved = editing
        ? await teachingApi.updateCourse(course!.id, payload)
        : await teachingApi.createCourse(payload);

      toast({
        tone: 'success',
        title: editing ? 'Đã lưu thay đổi môn học' : 'Đã tạo môn học mới',
        detail: `${saved.code} · ${saved.title}`,
      });
      onSaved(saved, action);
    } catch (e) {
      if (e instanceof ApiHttpError && typeof e.detail.field === 'string') {
        setErrors({ [e.detail.field]: e.message });
      } else {
        toast({ tone: 'error', title: 'Không lưu được môn học', detail: errMsg(e) });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const busy = busyAction !== null;

  useEffect(() => {
    lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('keydown', onKey);
    };
  }, [busy, onClose]);

  return (
    <div
      className="trn-wizard-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="trn-wizard-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={editing ? 'Chỉnh sửa môn học' : 'Tạo môn học'}
        style={{ maxWidth: 'min(880px, calc(100vw - 24px))' }}
      >
        <header className="trn-wizard-header">
          <div className="trn-wizard-header__left">
            <h2 className="trn-wizard-header__title">{editing ? 'Chỉnh sửa môn học' : 'Tạo môn học'}</h2>
          </div>

          <div className="trn-wizard-header__right">
            <button
              type="button"
              className="t-icon-btn t-modal__close t-icon-action--danger"
              aria-label="Đóng"
              title="Đóng"
              disabled={busy}
              onClick={onClose}
            >
              <IconX size={18} />
            </button>
          </div>
        </header>

        <div className="trn-wizard-body">
          <div className="trn-wizard-canvas">
            <div className="trn-doc-card">
              <div className="t-form-grid">
                <Field label="Tên môn học" required wide error={errors.title}>
                  <input
                    className="t-input"
                    value={f.title}
                    onChange={(e) => {
                      setF((p) => ({ ...p, title: e.target.value }));
                      if (errors.title) setErrors((prev) => ({ ...prev, title: '' }));
                    }}
                    maxLength={200}
                    placeholder="VD: Toán tư duy lớp 5 — Cơ bản"
                    autoFocus
                  />
                </Field>

                <Field label="Mã môn học" required error={errors.code}>
                  <input
                    className="t-input tabular-nums"
                    value={f.code}
                    onChange={(e) => {
                      setF((p) => ({ ...p, code: e.target.value.toUpperCase() }));
                      if (errors.code) setErrors((prev) => ({ ...prev, code: '' }));
                    }}
                    maxLength={40}
                    placeholder="VD: TOAN5-CB"
                    aria-label="Mã môn học"
                  />
                </Field>

                <Field label="Trạng thái" error={errors.status} asDiv>
                  <SearchableSelect
                    value={f.status}
                    onChange={(val) => setF((p) => ({ ...p, status: val as CourseStatus }))}
                    options={editing ? EDIT_STATUS_OPTIONS : CREATE_STATUS_OPTIONS}
                    searchable={false}
                    placeholder="Chọn trạng thái"
                    ariaLabel="Trạng thái môn học"
                  />
                </Field>

                <Field label="Đơn vị quản lý" wide={!canPickInstructor} error={errors.department_id} asDiv>
                  <SearchableSelect
                    value={f.department_id}
                    onChange={(deptId) =>
                      setF((p) => ({
                        ...p,
                        department_id: deptId,
                        co_teaching_department_ids: p.co_teaching_department_ids.filter((id) => id !== deptId),
                      }))
                    }
                    options={[{ value: '', label: 'Theo đơn vị mặc định' }, ...deptOptions]}
                    placeholder="Chọn đơn vị quản lý"
                    searchPlaceholder="Tìm theo mã hoặc tên đơn vị..."
                    ariaLabel="Đơn vị quản lý"
                  />
                </Field>

                {canPickInstructor && (
                  <Field
                    label="Giảng viên phụ trách biên soạn"
                    required
                    error={errors.instructor_id}
                    asDiv
                  >
                    <MultiSearchSelect
                      values={f.author_instructor_ids}
                      onChange={(vals) => {
                        setF((p) => ({ ...p, author_instructor_ids: vals }));
                        if (errors.instructor_id) setErrors((prev) => ({ ...prev, instructor_id: '' }));
                      }}
                      options={instructorOptions}
                      placeholder="Chọn giảng viên phụ trách biên soạn"
                      searchPlaceholder="Tìm giảng viên theo mã, tên hoặc đơn vị..."
                      emptyText="Không tìm thấy giảng viên phù hợp"
                      ariaLabel="Giảng viên phụ trách biên soạn"
                    />
                  </Field>
                )}

                <Field
                  label="Đơn vị phối hợp giảng dạy (tùy chọn)"
                  wide
                  asDiv
                >
                  <MultiSearchSelect
                    values={f.co_teaching_department_ids}
                    onChange={(vals) => setF((p) => ({ ...p, co_teaching_department_ids: vals }))}
                    options={coDeptOptions}
                    placeholder="Chọn các đơn vị phối hợp giảng dạy (tùy chọn)"
                    searchPlaceholder="Tìm đơn vị phối hợp theo mã hoặc tên..."
                    emptyText="Chưa có thêm đơn vị phối hợp khác"
                    ariaLabel="Các đơn vị phối hợp giảng dạy"
                  />
                </Field>

                <Field label="Mô tả mục tiêu & nội dung môn học" error={errors.description} wide>
                  <textarea
                    className="t-input"
                    rows={3}
                    value={f.description}
                    onChange={(e) => setF((p) => ({ ...p, description: e.target.value }))}
                    maxLength={2000}
                    placeholder="Mô tả ngắn gọn nội dung cốt lõi và mục tiêu cần đạt của môn học..."
                  />
                  <span className="t-muted t-small tabular-nums" style={{ textAlign: 'right' }}>
                    {f.description.length}/2000
                  </span>
                </Field>

                <Field
                  label="Đối tượng học viên (tùy chọn)"
                  error={errors.target_audience}
                  wide
                >
                  <textarea
                    className="t-input"
                    rows={2}
                    value={f.target_audience}
                    onChange={(e) => setF((p) => ({ ...p, target_audience: e.target.value }))}
                    maxLength={1000}
                    placeholder="VD: Học viên mới bắt đầu hoặc học sinh ôn thi nâng cao..."
                  />
                </Field>
              </div>
            </div>
          </div>
        </div>

        <footer className="trn-wizard-footer">
          <Btn variant="secondary" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <div className="trn-wizard-footer__actions">
            {editing ? (
              <Btn variant="primary" onClick={() => save('close')} loading={busyAction === 'close'} disabled={busy}>
                Lưu thay đổi
              </Btn>
            ) : (
              <>
                <Btn variant="secondary" onClick={() => save('close')} loading={busyAction === 'close'} disabled={busy}>
                  Lưu và đóng
                </Btn>
                <Btn variant="primary" onClick={() => save('continue')} loading={busyAction === 'continue'} disabled={busy}>
                  Tiếp tục
                </Btn>
              </>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
};
