import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  PageHeader,
  SearchInput,
  SegmentedControl,
  errMsg,
  fmtDateTime,
  useAsync,
  useDebounced,
  useToast,
} from '../../teaching/ui';
import { IconPlay, IconPlus } from '../../teaching/components/Icons';
import { PersonalStudentItem, personalApi } from '../api';

export const PersonalStudentsPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [addOpen, setAddOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [profileTab, setProfileTab] = useState<'overview' | 'sessions' | 'assignments' | 'skills' | 'notes'>('overview');

  const req = useAsync(() => personalApi.listStudents({ q: dq || undefined }), [dq]);
  const detailReq = useAsync(
    () => (selectedId ? personalApi.getStudent(selectedId) : Promise.resolve(null)),
    [selectedId]
  );

  const items = req.data?.items || [];

  const startOneOnOne = async (st: PersonalStudentItem) => {
    try {
      const res = await personalApi.instantSession({
        title: `Buổi 1-1: ${st.display_name}`,
        audience_type: 'INDIVIDUAL',
        student_ids: st.student_id ? [st.student_id] : [],
      });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi 1-1', detail: errMsg(ex) });
    }
  };

  return (
    <div className="t-page">
      <PageHeader
        title="Học viên của tôi"
        subtitle={`Tổng ${items.length.toLocaleString('vi-VN')} học viên`}
        actions={<Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setAddOpen(true)}>Thêm học viên</Btn>}
      />

      <div className="trn-filter-row">
        <div className="trn-filter-row__search">
          <SearchInput value={q} onChange={setQ} placeholder="Tìm theo tên, email, số điện thoại, thẻ…" label="Tìm học viên" />
        </div>
      </div>

      {req.loading && !req.data && <Loading rows={4} />}
      {req.error && <ErrorState error={req.error} onRetry={req.reload} />}

      {!req.loading && !req.error && items.length === 0 ? (
        <EmptyState
          title="Chưa có học viên nào"
          text="Thêm học viên cá nhân để quản lý buổi dạy 1-1, giao bài và theo dõi tiến độ riêng."
          action={<Btn variant="primary" onClick={() => setAddOpen(true)}>Thêm học viên đầu tiên</Btn>}
        />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: selectedId ? 'minmax(320px, 1fr) minmax(360px, 1.15fr)' : '1fr', gap: 16 }}>
          <div className="t-table-card t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Học viên</th>
                  <th className="t-num-col">Buổi</th>
                  <th className="t-num-col">Chính xác</th>
                  <th className="t-actions-col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((st) => (
                  <tr key={st.id} style={{ background: selectedId === st.id ? 'var(--brand-tint)' : undefined }}>
                    <td>
                      <button
                        type="button"
                        onClick={() => { setSelectedId(st.id); setProfileTab('overview'); }}
                        style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', textAlign: 'left', color: 'var(--text-primary)' }}
                      >
                        <strong>{st.display_name}</strong>
                      </button>
                      <div className="t-sub t-small">{st.email || st.phone || 'Chưa cập nhật liên hệ'}</div>
                    </td>
                    <td className="t-num-col tabular-nums">{st.sessions_count}</td>
                    <td className="t-num-col tabular-nums">{st.avg_accuracy_pct !== null ? `${st.avg_accuracy_pct}%` : '—'}</td>
                    <td className="t-actions-col">
                      <Btn small variant="primary" icon={<IconPlay size={12} />} onClick={() => void startOneOnOne(st)}>1-1</Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {selectedId && (
            <Card
              title={detailReq.data?.student.display_name || 'Hồ sơ học viên'}
              actions={<Btn small variant="ghost" onClick={() => setSelectedId(null)}>Đóng</Btn>}
            >
              {detailReq.loading ? (
                <Loading rows={3} />
              ) : detailReq.data ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <SegmentedControl
                    size="sm"
                    ariaLabel="Tab hồ sơ học viên"
                    value={profileTab}
                    onChange={setProfileTab}
                    options={[
                      { value: 'overview', label: 'Tổng quan' },
                      { value: 'sessions', label: 'Buổi học' },
                      { value: 'assignments', label: 'Bài giao' },
                      { value: 'skills', label: 'Năng lực' },
                      { value: 'notes', label: 'Ghi chú' },
                    ]}
                  />
                  {profileTab === 'overview' && (
                    <div className="t-sub" style={{ fontSize: 13, lineHeight: 1.7 }}>
                      <div><strong>Email:</strong> {detailReq.data.student.email || '—'}</div>
                      <div><strong>SĐT:</strong> {detailReq.data.student.phone || '—'}</div>
                      <div><strong>Nhóm:</strong> {detailReq.data.groups.map((g) => g.name).join(', ') || 'Chưa vào nhóm'}</div>
                      <div><strong>Liên kết tài khoản:</strong> {detailReq.data.student.student_id ? 'Đã liên kết' : 'Chưa liên kết'}</div>
                    </div>
                  )}
                  {profileTab === 'sessions' && (
                    detailReq.data.sessions.length === 0 ? <div className="t-sub t-small">Chưa có lịch sử buổi học.</div> :
                      detailReq.data.sessions.map((s) => (
                        <div key={s.session_id} style={{ padding: 8, borderBottom: '1px solid var(--border-subtle)', fontSize: 13 }}>
                          <strong>{s.session_title}</strong>
                          <div className="t-sub t-small">{s.scheduled_start_at ? fmtDateTime(s.scheduled_start_at) : s.lifecycle_status} · {s.attendance_status}</div>
                        </div>
                      ))
                  )}
                  {profileTab === 'assignments' && (
                    detailReq.data.assignments.length === 0 ? <div className="t-sub t-small">Chưa có bài giao trực tiếp.</div> :
                      detailReq.data.assignments.map((a) => (
                        <div key={a.id} style={{ padding: 8, borderBottom: '1px solid var(--border-subtle)', fontSize: 13 }}>
                          <strong>{a.title}</strong>
                          <div className="t-sub t-small">{a.due_at ? `Hạn: ${fmtDateTime(a.due_at)}` : 'Không giới hạn hạn'}</div>
                        </div>
                      ))
                  )}
                  {profileTab === 'skills' && (
                    detailReq.data.skills.length === 0 ? <div className="t-sub t-small">Chưa đủ dữ liệu đánh giá kỹ năng.</div> :
                      detailReq.data.skills.map((sk) => (
                        <div key={sk.skill} style={{ display: 'flex', justifyContent: 'space-between', padding: 8, borderBottom: '1px solid var(--border-subtle)', fontSize: 13 }}>
                          <span>{sk.skill} <span className="t-sub t-small">({sk.correct}/{sk.total})</span></span>
                          <strong className="tabular-nums">{sk.accuracy_pct}%</strong>
                        </div>
                      ))
                  )}
                  {profileTab === 'notes' && (
                    <div className="t-sub" style={{ fontSize: 13 }}>
                      <strong>Ghi chú riêng giáo viên (học viên không thấy):</strong>
                      <p>{detailReq.data.student.private_notes || 'Chưa có ghi chú.'}</p>
                    </div>
                  )}
                </div>
              ) : null}
            </Card>
          )}
        </div>
      )}

      {addOpen && (
        <AddStudentModal
          onClose={() => setAddOpen(false)}
          onSaved={() => {
            setAddOpen(false);
            req.reload();
          }}
        />
      )}
    </div>
  );
};

const AddStudentModal: React.FC<{ onClose: () => void; onSaved: () => void }> = ({ onClose, onSaved }) => {
  const toast = useToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await personalApi.createStudent({ display_name: name.trim(), email: email.trim(), phone: phone.trim(), private_notes: notes });
      toast({ tone: 'success', title: 'Đã thêm học viên' });
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được học viên', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Thêm học viên mới"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="ps-add-form" loading={busy}>Thêm học viên</Btn>
        </>
      }
    >
      <form id="ps-add-form" onSubmit={submit} className="t-form-grid">
        <Field label="Họ tên học viên" required wide>
          <input className="t-input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        </Field>
        <Field label="Email (tùy chọn)">
          <input className="t-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Số điện thoại (tùy chọn)">
          <input className="t-input" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Ghi chú riêng" wide>
          <textarea className="t-input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
};
