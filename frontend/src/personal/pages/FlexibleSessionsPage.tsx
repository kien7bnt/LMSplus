import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Btn,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  NumberInput,
  PageHeader,
  SegmentedControl,
  errMsg,
  fmtDateTime,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { IconPlay, IconPlus } from '../../teaching/components/Icons';
import { FlexibleSessionItem, SessionLifecycleStatus, personalApi } from '../api';

const STATUS_LABEL: Record<string, string> = {
  LIVE: 'Đang diễn ra',
  UNSCHEDULED: 'Chưa xếp lịch',
  SCHEDULED: 'Đã lên lịch',
  COMPLETED: 'Đã kết thúc',
  DRAFT: 'Nháp',
  CANCELLED: 'Đã hủy',
};

export const FlexibleSessionsPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') || 'ALL') as 'ALL' | SessionLifecycleStatus;
  const [createOpen, setCreateOpen] = useState(false);

  const req = useAsync(
    () => personalApi.listSessions(tab === 'ALL' ? {} : { lifecycle_status: tab }),
    [tab]
  );

  const setTab = (next: 'ALL' | SessionLifecycleStatus) => {
    const p = new URLSearchParams(sp);
    if (next === 'ALL') p.delete('tab');
    else p.set('tab', next);
    setSp(p, { replace: true });
  };

  const instantStart = async () => {
    try {
      const res = await personalApi.instantSession({
        idempotency_key: `instant_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi học', detail: errMsg(ex) });
    }
  };

  const cloneSession = async (s: FlexibleSessionItem) => {
    try {
      const res = await personalApi.cloneSession(s.session_id, { copy_items: true, copy_notes: true });
      toast({ tone: 'success', title: 'Đã nhân bản kế hoạch buổi học' });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không sao chép được buổi học', detail: errMsg(ex) });
    }
  };

  const items = req.data?.items || [];

  return (
    <div className="t-page">
      <PageHeader
        title="Buổi học linh hoạt"
        subtitle={`Tổng ${items.length.toLocaleString('vi-VN')} buổi học`}
        actions={
          <div className="t-actions">
            <Btn variant="secondary" icon={<IconPlus size={15} />} onClick={() => setCreateOpen(true)}>
              Chuẩn bị / Lên lịch
            </Btn>
            <Btn variant="primary" icon={<IconPlay size={15} />} onClick={() => void instantStart()}>
              Mở buổi ngay
            </Btn>
          </div>
        }
      />

      <SegmentedControl
        size="md"
        ariaLabel="Lọc trạng thái buổi học"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'ALL', label: 'Tất cả' },
          { value: 'LIVE', label: 'Đang diễn ra' },
          { value: 'UNSCHEDULED', label: 'Chưa xếp lịch' },
          { value: 'SCHEDULED', label: 'Đã lên lịch' },
          { value: 'COMPLETED', label: 'Đã kết thúc' },
        ]}
      />

      {req.loading && !req.data && <Loading rows={5} />}
      {req.error && <ErrorState error={req.error} onRetry={req.reload} />}

      {!req.loading && !req.error && items.length === 0 && (
        <EmptyState
          title="Chưa có buổi học nào"
          text="Bạn có thể mở buổi học ngay lập tức hoặc chuẩn bị trước buổi chưa xếp lịch."
          action={<Btn variant="primary" onClick={() => void instantStart()}>Mở buổi ngay</Btn>}
        />
      )}

      {items.length > 0 && (
        <div className="t-table-card t-table-wrap">
          <table className="t-table">
            <thead>
              <tr>
                <th>Buổi học</th>
                <th>Mã tham gia</th>
                <th>Lịch</th>
                <th className="t-num-col">Nội dung</th>
                <th className="t-num-col">Học viên</th>
                <th>Trạng thái</th>
                <th className="t-actions-col">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.session_id}>
                  <td>
                    <Link to={`/personal/sessions/${s.session_id}/room`} className="t-row-link">
                      <strong>{s.title}</strong>
                    </Link>
                    <div className="t-sub t-small">
                      {s.audience_type === 'INDIVIDUAL' ? '1-1' : s.audience_type === 'WORKSHOP' ? 'Workshop' : 'Nhóm'}
                      {s.group_name ? ` · ${s.group_name}` : ''}
                    </div>
                  </td>
                  <td className="tabular-nums" style={{ fontWeight: 700, color: 'var(--brand-ink)' }}>{s.join_code || '—'}</td>
                  <td className="t-sub tabular-nums">{s.scheduled_start_at ? fmtDateTime(s.scheduled_start_at) : 'Chưa xếp lịch'}</td>
                  <td className="t-num-col tabular-nums">{s.completed_items_count}/{s.items_count}</td>
                  <td className="t-num-col tabular-nums">{s.participants_count}</td>
                  <td>
                    <span style={{ fontWeight: 600, color: s.lifecycle_status === 'LIVE' ? 'var(--status-danger)' : s.lifecycle_status === 'COMPLETED' ? 'var(--status-success)' : 'var(--text-secondary)' }}>
                      {STATUS_LABEL[s.lifecycle_status] || s.lifecycle_status}
                    </span>
                  </td>
                  <td className="t-actions-col">
                    <div className="t-actions">
                      <Link className="t-btn t-btn--primary t-btn--sm" to={`/personal/sessions/${s.session_id}/room`}>
                        {s.lifecycle_status === 'LIVE' ? 'Đang dạy' : 'Mở phòng'}
                      </Link>
                      <Btn small variant="ghost" onClick={() => void cloneSession(s)}>Sao chép</Btn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {createOpen && (
        <CreateFlexibleSessionModal
          onClose={() => setCreateOpen(false)}
          onCreated={(session) => {
            setCreateOpen(false);
            nav(`/personal/sessions/${session.session_id}/room`);
          }}
        />
      )}
    </div>
  );
};

const CreateFlexibleSessionModal: React.FC<{
  onClose: () => void;
  onCreated: (s: FlexibleSessionItem) => void;
}> = ({ onClose, onCreated }) => {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'UNSCHEDULED' | 'SCHEDULED' | 'LIVE'>('UNSCHEDULED');
  const [audience, setAudience] = useState<'INDIVIDUAL' | 'GROUP' | 'WORKSHOP'>('GROUP');
  const [delivery, setDelivery] = useState<'ONLINE' | 'OFFLINE' | 'HYBRID'>('ONLINE');
  const [scheduledAt, setScheduledAt] = useState('');
  const [duration, setDuration] = useState('60');
  const [groupId, setGroupId] = useState('');
  const [selectedLessons, setSelectedLessons] = useState<string[]>([]);
  const [meetingUrl, setMeetingUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const lessonsReq = useAsync(() => personalApi.listLessons({}), []);
  const groupsReq = useAsync(() => personalApi.listGroups(), []);

  const toggleLesson = (id: string) => {
    setSelectedLessons((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await personalApi.createSession({
        title: title.trim() || undefined,
        mode,
        audience_type: audience,
        delivery_mode: delivery,
        scheduled_start_at: mode === 'SCHEDULED' && scheduledAt ? new Date(scheduledAt).toISOString() : null,
        duration_minutes: Number(duration) || 60,
        student_group_id: groupId || null,
        lesson_ids: selectedLessons,
        meeting_url: meetingUrl.trim(),
      });
      toast({ tone: 'success', title: 'Đã tạo buổi học' });
      onCreated(res.session);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được buổi học', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo buổi học linh hoạt"
      width={680}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="flx-create-form" loading={busy}>Tạo buổi học</Btn>
        </>
      }
    >
      <form id="flx-create-form" onSubmit={submit} className="t-form-grid">
        <Field label="Chế độ tạo" wide>
          <SegmentedControl
            size="sm"
            ariaLabel="Chế độ tạo buổi học"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'UNSCHEDULED', label: 'Chưa xếp lịch' },
              { value: 'SCHEDULED', label: 'Lên lịch cụ thể' },
              { value: 'LIVE', label: 'Mở dạy ngay' },
            ]}
          />
        </Field>
        <Field label="Tên buổi học" wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: TOEIC Reading — Part 5" />
        </Field>
        {mode === 'SCHEDULED' && (
          <Field label="Ngày giờ bắt đầu" required>
            <input className="t-input tabular-nums" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} required />
          </Field>
        )}
        <Field label="Thời lượng (phút)">
          <NumberInput className="t-input tabular-nums" value={duration} onChange={(e) => setDuration(e.target.value)} />
        </Field>
        <Field label="Đối tượng">
          <select className="t-input" value={audience} onChange={(e) => setAudience(e.target.value as 'INDIVIDUAL' | 'GROUP' | 'WORKSHOP')}>
            <option value="INDIVIDUAL">Dạy 1-1</option>
            <option value="GROUP">Nhóm học viên</option>
            <option value="WORKSHOP">Workshop</option>
          </select>
        </Field>
        <Field label="Hình thức">
          <select className="t-input" value={delivery} onChange={(e) => setDelivery(e.target.value as 'ONLINE' | 'OFFLINE' | 'HYBRID')}>
            <option value="ONLINE">Trực tuyến</option>
            <option value="OFFLINE">Trực tiếp</option>
            <option value="HYBRID">Kết hợp</option>
          </select>
        </Field>
        {(groupsReq.data?.items || []).length > 0 && (
          <Field label="Nhóm học viên (tùy chọn)">
            <select className="t-input" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">Không gắn nhóm</option>
              {(groupsReq.data?.items || []).map((g) => <option key={g.id} value={g.id}>{g.name} ({g.members_count})</option>)}
            </select>
          </Field>
        )}
        <Field label="Link học trực tuyến (Meet/Zoom)" wide>
          <input className="t-input" value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} placeholder="https://meet.google.com/..." />
        </Field>
        {(lessonsReq.data?.items || []).length > 0 && (
          <Field label={`Gắn bài giảng từ thư viện (${selectedLessons.length} đã chọn)`} wide>
            <div style={{ maxHeight: 160, overflowY: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {(lessonsReq.data?.items || []).map((l) => (
                <label key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
                  <input type="checkbox" checked={selectedLessons.includes(l.id)} onChange={() => toggleLesson(l.id)} />
                  <span>{l.title}</span>
                  <span className="t-sub t-small tabular-nums">({l.duration_minutes}p)</span>
                </label>
              ))}
            </div>
          </Field>
        )}
      </form>
    </Modal>
  );
};
