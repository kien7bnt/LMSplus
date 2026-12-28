import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getSavedAuthUser } from '../../api/elearningClient';
import { BlockView } from '../../teaching/BlockRenderer';
import { Btn, Card, EmptyState, Field, errMsg, useToast } from '../../teaching/ui';
import { SessionContentItem, personalApi } from '../api';

const GUEST_STORAGE_KEY = 'lmsplus_guest_session_v1';

export const JoinSessionPage: React.FC = () => {
  const { code: paramCode = '' } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const authedUser = getSavedAuthUser();

  const [codeInput, setCodeInput] = useState(paramCode.toUpperCase());
  const [displayName, setDisplayName] = useState(authedUser?.full_name || '');
  const [preview, setPreview] = useState<{
    session_id: string; title: string; instructor_name: string; lifecycle_status: string;
    allow_guest: boolean; is_locked: boolean;
  } | null>(null);
  const [joined, setJoined] = useState<{ session_id: string; guest_id: string | null; status: string } | null>(null);
  const [liveItems, setLiveItems] = useState<SessionContentItem[]>([]);
  const [sharedNotes, setSharedNotes] = useState<Array<{ id: string; body: string }>>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submittedMap, setSubmittedMap] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadPreview = useCallback(async (c: string) => {
    const clean = c.trim().toUpperCase();
    if (!clean) return;
    setError(null);
    try {
      const p = await personalApi.previewJoinCode(clean);
      setPreview(p);
    } catch (ex) {
      setError(errMsg(ex));
      setPreview(null);
    }
  }, []);

  useEffect(() => {
    if (paramCode) void loadPreview(paramCode);
  }, [paramCode, loadPreview]);

  const loadLive = useCallback(async () => {
    if (!joined) return;
    try {
      const res = await personalApi.liveView(joined.session_id, joined.guest_id);
      setLiveItems(res.content_items || []);
      setSharedNotes(res.shared_notes || []);
      if (res.session.participant_status) {
        setJoined((p) => (p ? { ...p, status: res.session.participant_status } : p));
      }
    } catch {
      // non-blocking
    }
  }, [joined?.session_id, joined?.guest_id]);

  useEffect(() => {
    if (!joined) return;
    void loadLive();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadLive();
    }, 3500);
    return () => window.clearInterval(timer);
  }, [joined, loadLive]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = codeInput.trim().toUpperCase();
    if (!clean) return;
    setBusy(true);
    setError(null);
    try {
      let existingGuestId: string | undefined;
      try {
        existingGuestId = JSON.parse(sessionStorage.getItem(GUEST_STORAGE_KEY) || '{}')[clean];
      } catch { /* ignore */ }
      const res = await personalApi.joinByCode(clean, {
        display_name: authedUser ? undefined : displayName.trim(),
        guest_id: authedUser ? undefined : existingGuestId,
        join_method: paramCode ? 'QR' : 'CODE',
        invite_token: sp.get('invite') || undefined,
      });
      if (res.guest_id) {
        try {
          const map = JSON.parse(sessionStorage.getItem(GUEST_STORAGE_KEY) || '{}');
          map[clean] = res.guest_id;
          sessionStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(map));
        } catch { /* ignore */ }
      }
      setJoined({ session_id: res.session_id, guest_id: res.guest_id, status: res.participant_status });
      toast({ tone: 'success', title: res.participant_status === 'PENDING' ? 'Đã gửi yêu cầu — chờ giáo viên duyệt' : 'Đã tham gia buổi học' });
    } catch (ex) {
      setError(errMsg(ex));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitItem = async (item: SessionContentItem) => {
    if (!joined) return;
    try {
      const res = await personalApi.submitSessionItem(joined.session_id, item.id, {
        answers,
        guest_id: joined.guest_id,
      });
      const msg = res.total_count > 0 ? `Đã nộp: đúng ${res.correct_count}/${res.total_count} (Lần ${res.attempt_number})` : 'Đã ghi nhận hoàn thành';
      setSubmittedMap((p) => ({ ...p, [item.id]: msg }));
      toast({ tone: 'success', title: msg });
    } catch (ex) {
      toast({ tone: 'error', title: 'Không nộp được bài', detail: errMsg(ex) });
    }
  };

  if (!joined) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--bg-shell-canvas)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <div style={{ width: '100%', maxWidth: 440, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: 28, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22 }}>Tham gia buổi học</h1>
            <p className="t-sub" style={{ margin: '6px 0 0' }}>Nhập mã buổi học do giáo viên cung cấp hoặc quét mã QR.</p>
          </div>
          <form onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Field label="Mã buổi học" required>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="t-input tabular-nums"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  placeholder="VD: ABC123"
                  maxLength={10}
                  style={{ fontWeight: 700, letterSpacing: '0.1em' }}
                  required
                />
                <Btn type="button" variant="secondary" onClick={() => void loadPreview(codeInput)}>Kiểm tra</Btn>
              </div>
            </Field>
            {preview && (
              <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)', fontSize: 13 }}>
                <strong>{preview.title}</strong>
                <div className="t-sub t-small">GV: {preview.instructor_name} · {preview.is_locked ? 'Đã khóa' : preview.allow_guest ? 'Cho phép khách' : 'Yêu cầu đăng nhập'}</div>
              </div>
            )}
            {!authedUser && (
              <Field label="Tên hiển thị của bạn" required>
                <input className="t-input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="VD: Minh Anh" required />
              </Field>
            )}
            {error && <div style={{ color: 'var(--status-danger)', fontSize: 13 }} role="alert">{error}</div>}
            <Btn variant="primary" type="submit" loading={busy}>Tham gia ngay</Btn>
            {authedUser && (
              <Btn variant="ghost" type="button" onClick={() => nav('/learn')}>← Quay lại trang học tập</Btn>
            )}
          </form>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-shell-canvas)', padding: 20 }}>
      <div style={{ maxWidth: 860, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-surface)', padding: '12px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}>
          <div>
            <strong>{preview?.title || 'Buổi học trực tiếp'}</strong>
            <div className="t-sub t-small">{joined.status === 'PENDING' ? 'Đang chờ giáo viên phê duyệt…' : 'Đã kết nối · Tự động cập nhật nội dung'}</div>
          </div>
          <Btn
            small
            variant="ghost"
            onClick={async () => {
              await personalApi.leaveSession(joined.session_id, joined.guest_id);
              setJoined(null);
            }}
          >
            Rời buổi
          </Btn>
        </div>

        {joined.status === 'PENDING' ? (
          <EmptyState title="Đang chờ giáo viên duyệt" text="Khi giáo viên phê duyệt, nội dung buổi học sẽ tự động hiển thị tại đây." />
        ) : liveItems.length === 0 ? (
          <EmptyState title="Giáo viên chưa mở nội dung nào" text="Hãy giữ màn hình này mở — nội dung sẽ hiện ngay khi giáo viên nhấn Mở cho học viên." />
        ) : (
          liveItems.map((it) => (
            <Card key={it.id} title={it.title}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {it.blocks && it.blocks.map((b) => (
                  <div key={b.id}>
                    <BlockView block={b as unknown as Parameters<typeof BlockView>[0]['block']} />
                    {b.block_type === 'quiz' && Array.isArray(b.content?.questions) && (
                      <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {(b.content.questions as Array<{ id?: string; prompt?: string; options?: Array<{ id: string; text: string }> }>).map((q, qi) => {
                          const qKey = q.id || `${b.id}_${qi}`;
                          return (
                            <div key={qKey} style={{ padding: 12, border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)' }}>
                              <div style={{ fontWeight: 600, marginBottom: 8 }}>{q.prompt}</div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {(q.options || []).map((opt) => (
                                  <label key={opt.id} style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer', fontSize: 14 }}>
                                    <input type="radio" name={qKey} checked={answers[qKey] === opt.id} onChange={() => setAnswers((p) => ({ ...p, [qKey]: opt.id }))} />
                                    <span>{opt.text}</span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <span className="t-sub t-small" style={{ color: 'var(--status-success)' }}>{submittedMap[it.id] || ''}</span>
                  <Btn variant="primary" onClick={() => void handleSubmitItem(it)}>Nộp bài / Đánh dấu hoàn thành</Btn>
                </div>
              </div>
            </Card>
          ))
        )}

        {sharedNotes.length > 0 && (
          <Card title="Ghi chú từ giáo viên">
            {sharedNotes.map((n) => (
              <p key={n.id} style={{ margin: '4px 0', fontSize: 14 }}>{n.body}</p>
            ))}
          </Card>
        )}
      </div>
    </div>
  );
};
