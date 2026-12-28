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
  errMsg,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { IconPlay, IconPlus } from '../../teaching/components/Icons';
import { StudentGroupItem, personalApi } from '../api';

export const StudentGroupsPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [memberName, setMemberName] = useState('');

  const req = useAsync(() => personalApi.listGroups(), []);
  const detailReq = useAsync(
    () => (activeGroupId ? personalApi.getGroup(activeGroupId) : Promise.resolve(null)),
    [activeGroupId]
  );

  const items = req.data?.items || [];

  const startGroupSession = async (g: StudentGroupItem) => {
    try {
      const res = await personalApi.instantSession({
        title: `Buổi nhóm: ${g.name}`,
        audience_type: 'GROUP',
        student_group_id: g.id,
      });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi học', detail: errMsg(ex) });
    }
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroupId || !memberName.trim()) return;
    try {
      await personalApi.addGroupMember(activeGroupId, { display_name: memberName.trim() });
      setMemberName('');
      detailReq.reload();
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được thành viên', detail: errMsg(ex) });
    }
  };

  return (
    <div className="t-page">
      <PageHeader
        title="Nhóm học viên"
        subtitle="Nhóm linh hoạt không yêu cầu khóa học, khung chương trình hay lịch cố định."
        actions={<Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setCreateOpen(true)}>Tạo nhóm</Btn>}
      />

      {req.loading && !req.data && <Loading rows={4} />}
      {req.error && <ErrorState error={req.error} onRetry={req.reload} />}

      {!req.loading && !req.error && items.length === 0 ? (
        <EmptyState
          title="Chưa có nhóm học viên nào"
          text="Tạo nhóm để mở buổi học nhanh và giao bài chung cho cả nhóm."
          action={<Btn variant="primary" onClick={() => setCreateOpen(true)}>Tạo nhóm đầu tiên</Btn>}
        />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: activeGroupId ? 'minmax(300px, 1fr) minmax(340px, 1.15fr)' : 'repeat(auto-fill, minmax(290px, 1fr))', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {items.map((g) => (
              <Card
                key={g.id}
                title={g.name}
                actions={
                  <div className="t-actions">
                    <Btn small variant="secondary" onClick={() => setActiveGroupId(g.id)}>Thành viên</Btn>
                    <Btn small variant="primary" icon={<IconPlay size={12} />} onClick={() => void startGroupSession(g)}>Dạy ngay</Btn>
                  </div>
                }
              >
                <div className="t-sub t-small">{g.description || 'Nhóm học viên tự do'}</div>
                <div className="t-sub t-small tabular-nums" style={{ marginTop: 6 }}>
                  {g.members_count} thành viên · {g.sessions_count} buổi học
                </div>
              </Card>
            ))}
          </div>

          {activeGroupId && detailReq.data && (
            <Card title={`Thành viên — ${detailReq.data.group.name}`} actions={<Btn small variant="ghost" onClick={() => setActiveGroupId(null)}>Đóng</Btn>}>
              <form onSubmit={addMember} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                <input className="t-input" value={memberName} onChange={(e) => setMemberName(e.target.value)} placeholder="Tên thành viên mới…" />
                <Btn small variant="primary" type="submit">Thêm</Btn>
              </form>
              {detailReq.data.members.length === 0 ? (
                <div className="t-sub t-small">Chưa có thành viên.</div>
              ) : (
                detailReq.data.members.map((m) => (
                  <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-subtle)', fontSize: 13 }}>
                    <span>{m.display_name}</span>
                    <Btn small variant="ghost" onClick={async () => { await personalApi.removeGroupMember(activeGroupId, m.id); detailReq.reload(); req.reload(); }}>Xóa</Btn>
                  </div>
                ))
              )}
            </Card>
          )}
        </div>
      )}

      {createOpen && (
        <CreateGroupModal
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            req.reload();
          }}
        />
      )}
    </div>
  );
};

const CreateGroupModal: React.FC<{ onClose: () => void; onSaved: () => void }> = ({ onClose, onSaved }) => {
  const toast = useToast();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await personalApi.createGroup({ name: name.trim(), description: desc.trim() });
      toast({ tone: 'success', title: 'Đã tạo nhóm học viên' });
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được nhóm', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo nhóm học viên"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="sg-add-form" loading={busy}>Tạo nhóm</Btn>
        </>
      }
    >
      <form id="sg-add-form" onSubmit={submit} className="t-form-grid">
        <Field label="Tên nhóm" required wide>
          <input className="t-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: TOEIC Target 650+" required autoFocus />
        </Field>
        <Field label="Mô tả (tùy chọn)" wide>
          <textarea className="t-input" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
};
