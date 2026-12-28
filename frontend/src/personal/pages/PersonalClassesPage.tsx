import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  NumberInput,
  PageHeader,
  SearchInput,
  ViewModeToggle,
  errMsg,
  fmtDateTime,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { IconPlay, IconPlus } from '../../teaching/components/Icons';
import { PersonalClassItem, PersonalCourseItem, personalApi } from '../api';

export const PersonalClassesPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [sp] = useSearchParams();
  const initialCourseFilter = sp.get('course_id') || '';

  const [q, setQ] = useState('');
  const [courseFilter, setCourseFilter] = useState(initialCourseFilter);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [editorTarget, setEditorTarget] = useState<PersonalClassItem | 'NEW' | null>(sp.get('create') === '1' ? 'NEW' : null);
  const [activeClassId, setActiveClassId] = useState<string | null>(null);
  const [stuName, setStuName] = useState('');
  const [stuEmail, setStuEmail] = useState('');

  const coursesReq = useAsync(() => personalApi.listCourses(), []);
  const req = useAsync(
    () => personalApi.listClasses({ course_id: courseFilter || undefined, q: q.trim() || undefined }),
    [courseFilter, q]
  );
  const detailReq = useAsync(
    () => (activeClassId ? personalApi.getClass(activeClassId) : Promise.resolve(null)),
    [activeClassId]
  );

  const items = req.data?.items || [];
  const courses = coursesReq.data?.items || [];

  const launchClassSession = async (cls: PersonalClassItem) => {
    try {
      const res = await personalApi.launchClassSession(cls.id, { mode: 'LIVE' });
      toast({ tone: 'success', title: 'Đã mở buổi học trực tiếp', detail: `Mã tham gia: ${res.session.join_code || ''}` });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi học', detail: errMsg(ex) });
    }
  };

  const addStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassId || !stuName.trim()) return;
    try {
      await personalApi.addClassStudent(activeClassId, {
        display_name: stuName.trim(),
        email: stuEmail.trim() || undefined,
      });
      setStuName('');
      setStuEmail('');
      detailReq.reload();
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được học viên', detail: errMsg(ex) });
    }
  };

  const removeStudent = async (memberId: string) => {
    if (!activeClassId) return;
    try {
      await personalApi.removeClassStudent(activeClassId, memberId);
      detailReq.reload();
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không xóa được học viên', detail: errMsg(ex) });
    }
  };

  const deleteClass = async (cls: PersonalClassItem) => {
    try {
      const res = await personalApi.deleteClass(cls.id);
      toast({ tone: 'success', title: res.archived_id ? 'Đã lưu trữ lớp học' : 'Đã xóa lớp học', detail: res.message });
      if (activeClassId === cls.id) setActiveClassId(null);
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không xóa được lớp học', detail: errMsg(ex) });
    }
  };

  return (
    <div className="t-page">
      <PageHeader
        title="Lớp học của tôi"
        subtitle="Tự tạo lớp dạy kèm, lớp nhóm hoặc lớp theo môn mong muốn — không cần trung tâm hay phê duyệt."
        actions={
          <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setEditorTarget('NEW')}>
            Tạo lớp học
          </Btn>
        }
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ width: 260, maxWidth: '100%' }}>
            <SearchInput value={q} onChange={setQ} placeholder="Tìm mã hoặc tên lớp..." />
          </div>
          <select className="t-input" style={{ width: 220 }} value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)}>
            <option value="">Tất cả môn học</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>
        </div>
        <ViewModeToggle mode={viewMode} onChange={setViewMode} />
      </div>

      {req.loading && !req.data && <Loading rows={4} />}
      {req.error && <ErrorState error={req.error} onRetry={req.reload} />}

      {!req.loading && !req.error && items.length === 0 ? (
        <EmptyState
          title="Chưa có lớp học nào"
          text="Tạo lớp mới để quản lý học viên, gắn môn học (tùy chọn) và mở buổi giảng dạy trực tiếp."
          action={<Btn variant="primary" onClick={() => setEditorTarget('NEW')}>Tạo lớp đầu tiên</Btn>}
        />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: activeClassId ? 'minmax(300px, 1fr) minmax(360px, 1.2fr)' : '1fr', gap: 14, alignItems: 'start' }}>
          {viewMode === 'table' ? (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Mã lớp</th>
                    <th>Tên lớp học</th>
                    <th>Môn học</th>
                    <th>Lịch / Phòng</th>
                    <th>Học viên</th>
                    <th>Buổi học</th>
                    <th style={{ textAlign: 'right' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((cls) => (
                    <tr key={cls.id}>
                      <td style={{ fontWeight: 700, color: 'var(--brand-ink)', whiteSpace: 'nowrap' }}>{cls.code}</td>
                      <td><strong>{cls.title}</strong></td>
                      <td>{cls.course_title || '—'}</td>
                      <td className="t-sub t-small">{[cls.schedule_text, cls.room].filter(Boolean).join(' · ') || 'Linh hoạt'}</td>
                      <td className="tabular-nums">{cls.student_count}{cls.max_students ? `/${cls.max_students}` : ''}</td>
                      <td className="tabular-nums">{cls.sessions_count}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <Btn small variant="secondary" onClick={() => setActiveClassId(cls.id)}>Chi tiết</Btn>
                          <Btn small variant="ghost" onClick={() => setEditorTarget(cls)}>Sửa</Btn>
                          <Btn small variant="primary" onClick={() => void launchClassSession(cls)}>Dạy ngay</Btn>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: activeClassId ? '1fr' : 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
              {items.map((cls) => (
                <Card
                  key={cls.id}
                  title={cls.title}
                  actions={
                    <div className="t-actions">
                      <Btn small variant="secondary" onClick={() => setActiveClassId(cls.id)}>Chi tiết</Btn>
                      <Btn small variant="primary" icon={<IconPlay size={12} />} onClick={() => void launchClassSession(cls)}>Dạy ngay</Btn>
                    </div>
                  }
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--brand-ink)' }}>
                    {cls.code}
                    {cls.course_title ? ` · Môn: ${cls.course_title}` : ''}
                  </div>
                  <div className="t-sub t-small" style={{ marginTop: 4 }}>
                    {cls.schedule_text || 'Lịch học linh hoạt'}
                    {cls.room ? ` · ${cls.room}` : ''}
                  </div>
                  <div className="t-sub t-small tabular-nums" style={{ marginTop: 6 }}>
                    {cls.student_count}{cls.max_students ? `/${cls.max_students}` : ''} học viên · {cls.sessions_count} buổi học
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <Btn small variant="ghost" onClick={() => setEditorTarget(cls)}>Sửa lớp</Btn>
                    <Btn small variant="ghost" onClick={() => void deleteClass(cls)}>
                      {cls.sessions_count > 0 ? 'Lưu trữ' : 'Xóa'}
                    </Btn>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {activeClassId && detailReq.data && (
            <Card
              title={`Quản lý lớp: ${detailReq.data.class_item.title}`}
              actions={<Btn small variant="ghost" onClick={() => setActiveClassId(null)}>Đóng</Btn>}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <form onSubmit={(e) => void addStudent(e)} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
                  <Field label="Thêm học viên vào lớp">
                    <input className="t-input" value={stuName} onChange={(e) => setStuName(e.target.value)} placeholder="Họ và tên" required />
                  </Field>
                  <Field label="Email (tùy chọn)">
                    <input className="t-input" type="email" value={stuEmail} onChange={(e) => setStuEmail(e.target.value)} placeholder="email@..." />
                  </Field>
                  <Btn type="submit" variant="primary">Thêm</Btn>
                </form>

                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                    Danh sách học viên ({detailReq.data.members.length})
                  </div>
                  {detailReq.data.members.length === 0 ? (
                    <div className="t-sub t-small">Chưa có học viên. Thêm nhanh ở trên hoặc gửi mã QR khi mở buổi dạy.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {detailReq.data.members.map((m) => (
                        <div
                          key={m.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '8px 10px',
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 'var(--radius-sm)',
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>{m.display_name}</div>
                            {m.email && <div className="t-sub t-small">{m.email}</div>}
                          </div>
                          <Btn small variant="ghost" onClick={() => void removeStudent(m.id)}>Gỡ</Btn>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                    Buổi học của lớp ({detailReq.data.sessions.length})
                  </div>
                  {detailReq.data.sessions.length === 0 ? (
                    <div className="t-sub t-small">Chưa có buổi học nào. Nhấn Dạy ngay để bắt đầu.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {detailReq.data.sessions.slice(0, 6).map((s) => (
                        <div
                          key={s.session_id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '8px 10px',
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 'var(--radius-sm)',
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>{s.session_title}</div>
                            <div className="t-sub t-small tabular-nums">
                              {s.scheduled_start_at ? fmtDateTime(s.scheduled_start_at) : (s.actual_start_at ? fmtDateTime(s.actual_start_at) : 'Chưa xếp lịch')}
                            </div>
                          </div>
                          <Btn small variant="secondary" onClick={() => nav(`/personal/sessions/${s.session_id}/room`)}>
                            Mở phòng
                          </Btn>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {editorTarget && (
        <ClassModal
          initial={editorTarget === 'NEW' ? null : editorTarget}
          defaultCourseId={initialCourseFilter}
          courses={courses}
          onClose={() => setEditorTarget(null)}
          onSaved={() => {
            setEditorTarget(null);
            req.reload();
          }}
        />
      )}
    </div>
  );
};

const ClassModal: React.FC<{
  initial: PersonalClassItem | null;
  defaultCourseId: string;
  courses: PersonalCourseItem[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ initial, defaultCourseId, courses, onClose, onSaved }) => {
  const toast = useToast();
  const [title, setTitle] = useState(initial?.title || '');
  const [code, setCode] = useState(initial?.code || '');
  const [courseId, setCourseId] = useState(initial?.course_id || defaultCourseId || '');
  const [scheduleText, setScheduleText] = useState(initial?.schedule_text || '');
  const [room, setRoom] = useState(initial?.room || '');
  const [deliveryMode, setDeliveryMode] = useState<'ONLINE' | 'OFFLINE' | 'HYBRID'>(initial?.delivery_mode || 'ONLINE');
  const [maxStudents, setMaxStudents] = useState(initial?.max_students ? String(initial.max_students) : '');
  const [description, setDescription] = useState(initial?.description || '');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast({ tone: 'error', title: 'Vui lòng nhập tên lớp học' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        code: code.trim() || undefined,
        course_id: courseId || null,
        schedule_text: scheduleText.trim(),
        room: room.trim(),
        delivery_mode: deliveryMode,
        max_students: maxStudents.trim() ? Number(maxStudents) : null,
        description: description.trim(),
      };
      if (initial) {
        await personalApi.updateClass(initial.id, payload);
        toast({ tone: 'success', title: 'Đã cập nhật lớp học' });
      } else {
        await personalApi.createClass(payload);
        toast({ tone: 'success', title: 'Đã tạo lớp học mới' });
      }
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được lớp học', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={initial ? 'Chỉnh sửa lớp học' : 'Tạo lớp học mới'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>Hủy</Btn>
          <Btn variant="primary" loading={saving} onClick={(e) => void submit(e)}>
            {initial ? 'Lưu thay đổi' : 'Tạo lớp học'}
          </Btn>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Field label="Tên lớp học" required>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="vd: Lớp TOEIC 650+ Tối T2-T4" required />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="Mã lớp (tùy chọn)">
            <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Tự sinh nếu để trống" />
          </Field>
          <Field label="Gắn môn học (tùy chọn)">
            <select className="t-input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">Không gắn môn</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="Hình thức dạy">
            <select className="t-input" value={deliveryMode} onChange={(e) => setDeliveryMode(e.target.value as 'ONLINE' | 'OFFLINE' | 'HYBRID')}>
              <option value="ONLINE">Trực tuyến</option>
              <option value="OFFLINE">Trực tiếp</option>
              <option value="HYBRID">Kết hợp</option>
            </select>
          </Field>
          <Field label="Sĩ số tối đa (tùy chọn)">
            <NumberInput className="t-input" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} min={1} placeholder="Không giới hạn" />
          </Field>
        </div>
        <Field label="Lịch học dự kiến (tùy chọn)">
          <input className="t-input" value={scheduleText} onChange={(e) => setScheduleText(e.target.value)} placeholder="vd: Thứ 2, Thứ 4 · 19:00 - 20:30" />
        </Field>
        <Field label="Phòng học / Link Meet, Zoom (tùy chọn)">
          <input className="t-input" value={room} onChange={(e) => setRoom(e.target.value)} placeholder="vd: Google Meet hoặc địa chỉ dạy kèm" />
        </Field>
        <Field label="Ghi chú thêm">
          <textarea className="t-input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Mô tả hoặc ghi chú cho lớp học..." />
        </Field>
      </form>
    </Modal>
  );
};
