import React, { useEffect, useMemo, useState } from 'react';
import { Course, CourseStatus, DepartmentItem, teachingApi } from '../../api';
import { MultiSearchSelect, SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import { Btn, Field, Modal, errMsg, useToast } from '../../ui';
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
    status: (c?.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT') as CourseStatus,
    description: c?.description || '',
    objectives: c?.objectives || '',
    target_audience: c?.target_audience || '',
  };
};

const STATUS_OPTIONS: SelectOption[] = [
  { value: 'DRAFT', label: 'Bản nháp', sublabel: 'Chỉ giảng viên & quản lý thấy' },
  { value: 'PUBLISHED', label: 'Xuất bản', sublabel: 'Sẵn sàng đưa vào lớp học' },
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
        objectives: f.objectives.trim(),
        target_audience: f.target_audience.trim(),
        co_teaching_department_ids: cleanCoDepts,
      };
      if (f.department_id) payload.department_id = f.department_id;
      if (canPickInstructor && f.author_instructor_ids.length > 0) {
        payload.instructor_id = f.author_instructor_ids[0];
        payload.author_instructor_ids = f.author_instructor_ids;
      }
      if (!editing || course?.status === 'DRAFT' || course?.status === 'PUBLISHED') {
        payload.status = f.status;
      }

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

  return (
    <Modal
      title={editing ? 'Chỉnh sửa môn học' : 'Tạo môn học'}
      onClose={onClose}
      width={760}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <div style={{display:'flex', gap:8}}>
            <Btn variant="secondary" onClick={() => save('close')} loading={busyAction === 'close'} disabled={busy}>
              Lưu và đóng
            </Btn>
            <Btn variant="primary" onClick={() => save('continue')} loading={busyAction === 'continue'} disabled={busy}>
              Tiếp tục
            </Btn>
          </div>
          
        </>
      }
    >
      <div className="t-form-grid">
        <Field label="Mã môn học" required error={errors.code}>
          <input
            className="t-input"
            value={f.code}
            onChange={(e) => {
              setF((p) => ({ ...p, code: e.target.value }));
              if (errors.code) setErrors((prev) => ({ ...prev, code: '' }));
            }}
            maxLength={40}
            placeholder="vd: TOAN10-CB"
            style={{ textTransform: 'uppercase' }}
          />
        </Field>

        <Field label="Môn học" required error={errors.title}>
          <input
            className="t-input"
            value={f.title}
            onChange={(e) => {
              setF((p) => ({ ...p, title: e.target.value }));
              if (errors.title) setErrors((prev) => ({ ...prev, title: '' }));
            }}
            maxLength={200}
            placeholder="vd: Toán học lớp 10"
          />
        </Field>

        <Field label="Đơn vị quản lý" error={errors.department_id} asDiv>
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

        <Field label="Trạng thái" error={errors.status} asDiv>
          <SearchableSelect
            value={f.status}
            onChange={(val) => setF((p) => ({ ...p, status: val as CourseStatus }))}
            options={STATUS_OPTIONS}
            searchable={false}
            placeholder="Chọn trạng thái"
            ariaLabel="Trạng thái môn học"
          />
        </Field>

        <Field
          label="Các đơn vị phối hợp giảng dạy (tùy chọn)"
          wide
          asDiv
        >
          <MultiSearchSelect
            values={f.co_teaching_department_ids}
            onChange={(vals) => setF((p) => ({ ...p, co_teaching_department_ids: vals }))}
            options={coDeptOptions}
            placeholder="Chọn các đơn vị phối hợp giảng dạy"
            searchPlaceholder="Tìm đơn vị phối hợp theo mã hoặc tên..."
            emptyText="Chưa có thêm đơn vị phối hợp khác"
            ariaLabel="Các đơn vị phối hợp giảng dạy"
          />
        </Field>

        {canPickInstructor && (
          <Field
            label="Giảng viên phụ trách & đồng giảng dạy"
            required
            error={errors.instructor_id}
            wide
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

        <Field label="Mô tả ngắn / Mục tiêu môn học" error={errors.description} wide>
          <textarea
            className="t-input"
            rows={3}
            value={f.description}
            onChange={(e) => setF((p) => ({ ...p, description: e.target.value }))}
            maxLength={2000}
            placeholder="Nhập mô tả ngắn gọn và mục tiêu cần đạt của môn học..."
          />
        </Field>

        <Field
          label="Chuẩn đầu ra chung của môn học"
          error={errors.objectives}
          wide
        >
          <textarea
            className="t-input"
            rows={3}
            value={f.objectives}
            onChange={(e) => setF((p) => ({ ...p, objectives: e.target.value }))}
            maxLength={5000}
            placeholder="Nhập thông tin chuẩn đầu ra chung sau khi hoàn thành môn học..."
          />
        </Field>

        <Field
          label="Đối tượng học"
          error={errors.target_audience}
          wide
        >
          <textarea
            className="t-input"
            rows={2}
            value={f.target_audience}
            onChange={(e) => setF((p) => ({ ...p, target_audience: e.target.value }))}
            maxLength={1000}
            placeholder="VD: Học sinh lớp 10 ban Khoa học Tự nhiên, sinh viên năm nhất ngành CNTT..."
          />
        </Field>
      </div>
    </Modal>
  );
};
