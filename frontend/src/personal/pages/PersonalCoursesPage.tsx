import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
  useAsync,
  useToast,
} from '../../teaching/ui';
import { IconPlus } from '../../teaching/components/Icons';
import { PersonalCourseItem, personalApi } from '../api';

export const PersonalCoursesPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [editorTarget, setEditorTarget] = useState<PersonalCourseItem | 'NEW' | null>(null);

  const req = useAsync(
    () => personalApi.listCourses({ q: q.trim() || undefined, archived: showArchived ? 1 : undefined }),
    [q, showArchived]
  );

  const items = req.data?.items || [];

  const handleDelete = async (c: PersonalCourseItem) => {
    try {
      const res = await personalApi.deleteCourse(c.id);
      toast({
        tone: 'success',
        title: res.archived_id ? 'Đã chuyển môn học sang lưu trữ' : 'Đã xóa môn học',
        detail: res.message,
      });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không xóa được môn học', detail: errMsg(ex) });
    }
  };

  return (
    <div className="t-page">
      <PageHeader
        title="Môn học của tôi"
        subtitle="Tự tạo và quản lý môn học riêng theo nhu cầu giảng dạy cá nhân — không cần khoa, bộ môn hay trung tâm."
        actions={
          <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setEditorTarget('NEW')}>
            Tạo môn học
          </Btn>
        }
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ width: 280, maxWidth: '100%' }}>
            <SearchInput value={q} onChange={setQ} placeholder="Tìm mã hoặc tên môn học..." />
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            Hiển thị cả môn đã lưu trữ
          </label>
        </div>
        <ViewModeToggle mode={viewMode} onChange={setViewMode} />
      </div>

      {req.loading && !req.data && <Loading rows={4} />}
      {req.error && <ErrorState error={req.error} onRetry={req.reload} />}

      {!req.loading && !req.error && items.length === 0 ? (
        <EmptyState
          title="Chưa có môn học nào"
          text="Hãy tạo môn học đầu tiên để gom bài giảng và mở các lớp học tương ứng."
          action={<Btn variant="primary" onClick={() => setEditorTarget('NEW')}>Tạo môn học đầu tiên</Btn>}
        />
      ) : viewMode === 'table' ? (
        <div className="t-table-wrap">
          <table className="t-table">
            <thead>
              <tr>
                <th>Mã môn</th>
                <th>Tên môn học</th>
                <th>Lĩnh vực</th>
                <th>Số lớp</th>
                <th>Bài giảng</th>
                <th>Số tiết</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 700, color: 'var(--brand-ink)', whiteSpace: 'nowrap' }}>{c.code}</td>
                  <td>
                    <strong>{c.title}</strong>
                    {c.status === 'ARCHIVED' && <span className="t-sub t-small"> · Đã lưu trữ</span>}
                  </td>
                  <td>{c.subject || '—'}</td>
                  <td className="tabular-nums">{c.classes_count}</td>
                  <td className="tabular-nums">{c.lessons_count}</td>
                  <td className="tabular-nums">{c.theory_periods + c.practice_periods}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <Btn small variant="primary" onClick={() => nav(`/personal/classes?course_id=${encodeURIComponent(c.id)}&create=1`)}>+ Mở lớp</Btn>
                      <Btn small variant="secondary" onClick={() => setEditorTarget(c)}>Sửa</Btn>
                      <Btn small variant="ghost" onClick={() => void handleDelete(c)}>
                        {c.classes_count > 0 ? 'Lưu trữ' : 'Xóa'}
                      </Btn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
          {items.map((c) => (
            <Card
              key={c.id}
              title={c.title}
              actions={
                <div className="t-actions">
                  <Btn small variant="secondary" onClick={() => setEditorTarget(c)}>Sửa</Btn>
                  <Btn small variant="ghost" onClick={() => void handleDelete(c)}>
                    {c.classes_count > 0 ? 'Lưu trữ' : 'Xóa'}
                  </Btn>
                </div>
              }
            >
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--brand-ink)', marginBottom: 4 }}>
                {c.code}{c.status === 'ARCHIVED' ? ' · Đã lưu trữ' : ''}
              </div>
              <div className="t-sub t-small" style={{ minHeight: 34 }}>
                {c.description || 'Chưa có mô tả cho môn học này.'}
              </div>
              <div className="t-sub t-small tabular-nums" style={{ marginTop: 10 }}>
                {c.classes_count} lớp học · {c.lessons_count} bài giảng · {c.theory_periods + c.practice_periods} tiết
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <Btn small variant="primary" onClick={() => nav(`/personal/classes?course_id=${encodeURIComponent(c.id)}&create=1`)}>
                  + Mở lớp môn này
                </Btn>
                <Link className="t-btn t-btn--secondary" style={{ height: 30, padding: '0 10px', fontSize: 12 }} to={`/personal/lessons?subject=${encodeURIComponent(c.subject || c.title)}`}>
                  Bài giảng
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      {editorTarget && (
        <CourseModal
          initial={editorTarget === 'NEW' ? null : editorTarget}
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

const CourseModal: React.FC<{
  initial: PersonalCourseItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ initial, onClose, onSaved }) => {
  const toast = useToast();
  const [title, setTitle] = useState(initial?.title || '');
  const [code, setCode] = useState(initial?.code || '');
  const [subject, setSubject] = useState(initial?.subject || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [objectives, setObjectives] = useState(initial?.objectives || '');
  const [theory, setTheory] = useState(String(initial?.theory_periods ?? 0));
  const [practice, setPractice] = useState(String(initial?.practice_periods ?? 0));
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast({ tone: 'error', title: 'Vui lòng nhập tên môn học' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        code: code.trim() || undefined,
        subject: subject.trim() || undefined,
        description: description.trim(),
        objectives: objectives.trim(),
        theory_periods: Number(theory || 0),
        practice_periods: Number(practice || 0),
      };
      if (initial) {
        await personalApi.updateCourse(initial.id, payload);
        toast({ tone: 'success', title: 'Đã cập nhật môn học' });
      } else {
        await personalApi.createCourse(payload);
        toast({ tone: 'success', title: 'Đã tạo môn học mới' });
      }
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được môn học', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={initial ? 'Chỉnh sửa môn học' : 'Tạo môn học mới'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>Hủy</Btn>
          <Btn variant="primary" loading={saving} onClick={(e) => void submit(e)}>
            {initial ? 'Lưu thay đổi' : 'Tạo môn học'}
          </Btn>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Field label="Tên môn học" required>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="vd: Toán 12, TOEIC Listening, Tiếng Nhật N5" required />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="Mã môn (tùy chọn)">
            <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Tự sinh nếu để trống" />
          </Field>
          <Field label="Nhóm / Lĩnh vực">
            <input className="t-input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="vd: Ngoại ngữ, Tin học" />
          </Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="Số tiết lý thuyết">
            <NumberInput className="t-input" value={theory} onChange={(e) => setTheory(e.target.value)} min={0} />
          </Field>
          <Field label="Số tiết thực hành">
            <NumberInput className="t-input" value={practice} onChange={(e) => setPractice(e.target.value)} min={0} />
          </Field>
        </div>
        <Field label="Mô tả ngắn">
          <textarea className="t-input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Nội dung tổng quan của môn học..." />
        </Field>
        <Field label="Mục tiêu đầu ra (tùy chọn)">
          <textarea className="t-input" rows={2} value={objectives} onChange={(e) => setObjectives(e.target.value)} placeholder="Học viên đạt được gì sau khi hoàn thành..." />
        </Field>
      </form>
    </Modal>
  );
};
