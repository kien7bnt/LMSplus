import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BlockView } from '../../teaching/BlockRenderer';
import {
  Btn,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  NumberInput,
  SegmentedControl,
  errMsg,
  fmtDateTime,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { FlexibleSessionItem, SessionContentItem, SessionParticipantItem, personalApi } from '../api';
import { QrCodeSvg } from '../QrCodeSvg';

export const TeachingRoomPage: React.FC = () => {
  const { sessionId = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();

  const [session, setSession] = useState<FlexibleSessionItem | null>(null);
  const [items, setItems] = useState<SessionContentItem[]>([]);
  const [participants, setParticipants] = useState<SessionParticipantItem[]>([]);
  const [notes, setNotes] = useState<Array<{ id: string; note_type: string; body: string; created_at: string }>>([]);
  const [progress, setProgress] = useState<Array<{ id: string; content_item_id: string; participant_key: string; correct_count: number; total_count: number; score: number | null; max_score: number | null; updated_at: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [presentationMode, setPresentationMode] = useState(false);
  const [rightTab, setRightTab] = useState<'students' | 'attendance' | 'results' | 'notes'>('students');
  const [rightOpen, setRightOpen] = useState(true);
  const [qrOpen, setQrOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [noteBody, setNoteBody] = useState('');
  const [noteType, setNoteType] = useState<'PRIVATE_TEACHER' | 'SHARED_SUMMARY'>('PRIVATE_TEACHER');
  const [elapsedSec, setElapsedSec] = useState(0);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await personalApi.getSession(sessionId);
      setSession(res.session);
      setItems(res.content_items || []);
      setParticipants(res.participants || []);
      setNotes(res.notes || []);
      setProgress(res.progress || []);
      setError(null);
    } catch (ex) {
      if (!silent) setError(ex);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => { void load(false); }, [load]);

  // Lightweight polling while LIVE (compatible with Vercel Serverless — no WebSocket needed)
  useEffect(() => {
    if (!session || session.lifecycle_status !== 'LIVE') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [session?.lifecycle_status, load]);

  // Elapsed timer while LIVE
  useEffect(() => {
    if (!session || session.lifecycle_status !== 'LIVE' || !session.actual_start_at) {
      setElapsedSec(0);
      return;
    }
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - Date.parse(session.actual_start_at!)) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [session?.lifecycle_status, session?.actual_start_at]);

  if (loading && !session) return <div className="t-page"><Loading rows={6} /></div>;
  if (error || !session) return <div className="t-page"><ErrorState error={error} onRetry={() => void load(false)} /></div>;

  const activeItem = items.find((i) => i.id === session.active_content_item_id) || items[0] || null;
  const activeIdx = activeItem ? items.findIndex((i) => i.id === activeItem.id) : -1;
  const joinUrl = `${window.location.origin}/join/${session.join_code || ''}`;
  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');
  const unfinishedItems = items.filter((i) => ['PENDING', 'IN_PROGRESS', 'DEFERRED'].includes(i.teaching_status));

  const transition = async (target: 'LIVE' | 'COMPLETED' | 'UNSCHEDULED' | 'CANCELLED') => {
    try {
      await personalApi.transitionSession(session.session_id, target);
      toast({ tone: 'success', title: target === 'LIVE' ? 'Đã bắt đầu buổi học' : target === 'COMPLETED' ? 'Đã kết thúc buổi học' : 'Đã cập nhật trạng thái' });
      await load(true);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không chuyển được trạng thái', detail: errMsg(ex) });
    }
  };

  const selectItem = async (itemId: string) => {
    try {
      await personalApi.setActiveItem(session.session_id, itemId);
      setSession((prev) => (prev ? { ...prev, active_content_item_id: itemId } : prev));
      await load(true);
    } catch (ex) {
      toast({ tone: 'error', title: 'Lỗi chuyển nội dung', detail: errMsg(ex) });
    }
  };

  const patchItem = async (itemId: string, body: Record<string, unknown>) => {
    try {
      await personalApi.updateSessionItem(session.session_id, itemId, body);
      await load(true);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không cập nhật được mục', detail: errMsg(ex) });
    }
  };

  const moveItem = async (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[idx], next[target]] = [next[target], next[idx]];
    setItems(next);
    try {
      await personalApi.reorderSessionItems(session.session_id, next.map((x) => x.id));
    } catch {
      void load(true);
    }
  };

  const updateParticipant = async (pid: string, patch: { status?: string; attendance_status?: string }) => {
    try {
      await personalApi.updateParticipant(session.session_id, pid, patch);
      await load(true);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không cập nhật được học viên', detail: errMsg(ex) });
    }
  };

  const saveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    try {
      await personalApi.addSessionNote(session.session_id, { body: noteBody.trim(), note_type: noteType });
      setNoteBody('');
      await load(true);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được ghi chú', detail: errMsg(ex) });
    }
  };

  const stripPresentationAnswers = (block: Record<string, unknown>) => {
    if (!presentationMode) return block;
    const content = block.content && typeof block.content === 'object' ? { ...(block.content as Record<string, unknown>) } : {};
    if (Array.isArray(content.questions)) {
      content.questions = (content.questions as Array<Record<string, unknown>>).map((q) => {
        const clean = { ...q };
        delete clean.explanation;
        delete clean.correct_feedback;
        delete clean.wrong_feedback;
        if (Array.isArray(clean.options)) {
          clean.options = (clean.options as Array<Record<string, unknown>>).map((o) => {
            const co = { ...o };
            delete co.is_correct;
            return co;
          });
        }
        return clean;
      });
    }
    return { ...block, content };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 64px)', background: 'var(--bg-shell-canvas)' }}>
      {/* Room Header */}
      <div
        style={{
          padding: '10px 16px',
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <Link to="/personal/sessions" className="t-btn t-btn--ghost t-btn--sm">← Buổi học</Link>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{session.title}</strong>
              <span style={{ fontSize: 12, fontWeight: 700, color: session.lifecycle_status === 'LIVE' ? 'var(--status-danger)' : session.lifecycle_status === 'COMPLETED' ? 'var(--status-success)' : 'var(--brand-ink)' }}>
                {session.lifecycle_status === 'LIVE' ? `● LIVE ${mm}:${ss}` : session.lifecycle_status}
              </span>
            </div>
            <div className="t-sub t-small tabular-nums">
              {participants.filter((p) => p.status === 'APPROVED').length} học viên ({participants.filter((p) => p.is_online).length} online)
              {session.join_code ? ` · Mã: ${session.join_code}` : ''}
            </div>
          </div>
        </div>

        <div className="t-actions" style={{ flexWrap: 'wrap' }}>
          <Btn small variant="secondary" onClick={() => setQrOpen(true)}>Mã &amp; QR</Btn>
          <Btn small variant={presentationMode ? 'primary' : 'secondary'} onClick={() => setPresentationMode((m) => !m)}>
            {presentationMode ? 'Đang trình chiếu' : 'Trình chiếu'}
          </Btn>
          {!presentationMode && (
            <Btn small variant="ghost" onClick={() => setRightOpen((o) => !o)}>{rightOpen ? 'Ẩn bảng phải' : 'Hiện bảng phải'}</Btn>
          )}
          {['DRAFT', 'UNSCHEDULED', 'SCHEDULED'].includes(session.lifecycle_status) && (
            <Btn small variant="primary" onClick={() => void transition('LIVE')}>Bắt đầu dạy</Btn>
          )}
          {session.lifecycle_status === 'LIVE' && (
            <Btn small variant="primary" onClick={() => setEndOpen(true)}>Kết thúc buổi</Btn>
          )}
        </div>
      </div>

      {/* 3-Column Teaching Area */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        {/* Left Rail: Content Builder */}
        {!presentationMode && (
          <aside
            style={{
              width: 280,
              flexShrink: 0,
              background: 'var(--bg-surface)',
              borderRight: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: 12, borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 13 }}>Nội dung buổi ({items.length})</strong>
              <Btn small variant="primary" onClick={() => setAddOpen(true)}>+ Thêm</Btn>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {items.length === 0 ? (
                <div className="t-sub t-small" style={{ padding: 12 }}>Chưa có bài giảng. Nhấn <strong>+ Thêm</strong> để gắn bài giảng hoặc hoạt động ngay cả khi đang dạy.</div>
              ) : (
                items.map((it, idx) => {
                  const isActive = activeItem?.id === it.id;
                  return (
                    <div
                      key={it.id}
                      style={{
                        padding: 10,
                        borderRadius: 'var(--radius-sm)',
                        border: `1px solid ${isActive ? 'var(--brand-primary)' : 'var(--border-subtle)'}`,
                        background: isActive ? 'var(--brand-tint)' : 'var(--bg-surface)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void selectItem(it.id)}
                        style={{ textAlign: 'left', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', color: 'var(--text-primary)' }}
                      >
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{idx + 1}. {it.title}</div>
                        <div className="t-sub t-small tabular-nums">
                          {it.item_type} · {it.duration_minutes}p · {it.teaching_status === 'COMPLETED' ? 'Đã dạy' : it.teaching_status === 'IN_PROGRESS' ? 'Đang dạy' : it.teaching_status === 'DEFERRED' ? 'Chuyển sau' : 'Chờ'}
                          {it.visibility_status === 'OPEN' ? ' · Đã mở HV' : ''}
                        </div>
                      </button>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <button type="button" className="t-btn t-btn--ghost t-btn--sm" onClick={() => void moveItem(idx, -1)} disabled={idx === 0}>↑</button>
                        <button type="button" className="t-btn t-btn--ghost t-btn--sm" onClick={() => void moveItem(idx, 1)} disabled={idx === items.length - 1}>↓</button>
                        <button type="button" className="t-btn t-btn--secondary t-btn--sm" onClick={() => void patchItem(it.id, { visibility_status: it.visibility_status === 'OPEN' ? 'HIDDEN' : 'OPEN' })}>
                          {it.visibility_status === 'OPEN' ? 'Ẩn HV' : 'Mở HV'}
                        </button>
                        <button type="button" className="t-btn t-btn--ghost t-btn--sm" onClick={() => void patchItem(it.id, { teaching_status: it.teaching_status === 'COMPLETED' ? 'PENDING' : 'COMPLETED' })}>
                          {it.teaching_status === 'COMPLETED' ? 'Hoàn tác' : 'Xong'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Center Stage */}
        <main style={{ flex: 1, overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {!activeItem ? (
            <EmptyState
              title="Phòng dạy đã sẵn sàng"
              text="Gắn bài giảng từ thư viện hoặc chiếu mã QR để học viên tham gia ngay."
              action={
                <div className="t-actions">
                  <Btn variant="secondary" onClick={() => setQrOpen(true)}>Hiện mã QR</Btn>
                  <Btn variant="primary" onClick={() => setAddOpen(true)}>+ Thêm nội dung</Btn>
                </div>
              }
            />
          ) : (
            <div style={{ maxWidth: 880, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)', padding: 24 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 20 }}>{activeItem.title}</h2>
                    <div className="t-sub t-small tabular-nums">
                      {activeItem.duration_minutes} phút
                      {activeItem.lesson_version_number ? ` · Phiên bản v${activeItem.lesson_version_number}` : ''}
                      {activeItem.visibility_status === 'OPEN' ? ' · Đang mở cho học viên' : ' · Đang ẩn với học viên'}
                    </div>
                  </div>
                  <div className="t-actions">
                    <Btn small variant={activeItem.visibility_status === 'OPEN' ? 'secondary' : 'primary'} onClick={() => void patchItem(activeItem.id, { visibility_status: activeItem.visibility_status === 'OPEN' ? 'HIDDEN' : 'OPEN' })}>
                      {activeItem.visibility_status === 'OPEN' ? 'Ẩn khỏi học viên' : 'Mở cho học viên'}
                    </Btn>
                  </div>
                </div>

                {!presentationMode && activeItem.teacher_note && (
                  <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--status-warning-bg)', color: 'var(--status-warning)', fontSize: 13, marginBottom: 16 }}>
                    <strong>Ghi chú GV (ẩn khi trình chiếu):</strong> {activeItem.teacher_note}
                  </div>
                )}

                {activeItem.blocks && activeItem.blocks.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    {activeItem.blocks.map((b) => (
                      <BlockView key={b.id} block={stripPresentationAnswers(b as unknown as Record<string, unknown>) as unknown as Parameters<typeof BlockView>[0]['block']} />
                    ))}
                  </div>
                ) : (
                  <div className="t-sub" style={{ fontSize: 14 }}>
                    {String((activeItem.content as { body?: string; description?: string })?.body || (activeItem.content as { description?: string })?.description || 'Hoạt động giảng dạy tự do — chưa gắn nội dung chi tiết.')}
                  </div>
                )}
              </div>

              {/* Control Bar */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)', padding: '10px 14px' }}>
                <Btn small variant="secondary" disabled={activeIdx <= 0} onClick={() => activeIdx > 0 && void selectItem(items[activeIdx - 1].id)}>← Nội dung trước</Btn>
                <Btn small variant="secondary" onClick={() => void patchItem(activeItem.id, { teaching_status: 'COMPLETED' })}>Đánh dấu đã dạy</Btn>
                <Btn small variant="primary" disabled={activeIdx >= items.length - 1} onClick={() => activeIdx < items.length - 1 && void selectItem(items[activeIdx + 1].id)}>Nội dung tiếp →</Btn>
              </div>
            </div>
          )}
        </main>

        {/* Right Panel */}
        {!presentationMode && rightOpen && (
          <aside
            style={{
              width: 310,
              flexShrink: 0,
              background: 'var(--bg-surface)',
              borderLeft: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: 8, borderBottom: '1px solid var(--border-subtle)' }}>
              <SegmentedControl
                size="sm"
                ariaLabel="Tab bảng điều khiển"
                value={rightTab}
                onChange={setRightTab}
                options={[
                  { value: 'students', label: 'HV' },
                  { value: 'attendance', label: 'Điểm danh' },
                  { value: 'results', label: 'Kết quả' },
                  { value: 'notes', label: 'Ghi chú' },
                ]}
              />
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {rightTab === 'students' && (
                participants.length === 0 ? (
                  <div className="t-sub t-small">Chưa có học viên nào tham gia. Mở <strong>Mã &amp; QR</strong> để mời học viên.</div>
                ) : (
                  participants.map((p) => (
                    <div key={p.id} style={{ padding: 8, border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', fontSize: 13 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{p.display_name}</strong>
                        <span style={{ fontSize: 11, color: p.is_online ? 'var(--status-success)' : 'var(--text-muted)' }}>
                          {p.is_online ? '● Online' : p.participant_role === 'GUEST' ? 'Khách' : 'Offline'}
                        </span>
                      </div>
                      <div className="t-actions" style={{ marginTop: 6 }}>
                        {p.status === 'PENDING' && (
                          <>
                            <Btn small variant="primary" onClick={() => void updateParticipant(p.id, { status: 'APPROVED' })}>Duyệt</Btn>
                            <Btn small variant="ghost" onClick={() => void updateParticipant(p.id, { status: 'REJECTED' })}>Từ chối</Btn>
                          </>
                        )}
                        {p.status === 'APPROVED' && (
                          <Btn small variant="ghost" onClick={() => void updateParticipant(p.id, { status: 'REMOVED' })}>Mời ra</Btn>
                        )}
                      </div>
                    </div>
                  ))
                )
              )}

              {rightTab === 'attendance' && (
                participants.filter((p) => p.status === 'APPROVED').map((p) => (
                  <div key={p.id} style={{ padding: 8, border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <strong>{p.display_name}</strong>
                    <select className="t-input" value={p.attendance_status} onChange={(e) => void updateParticipant(p.id, { attendance_status: e.target.value })}>
                      <option value="NOT_MARKED">Chưa điểm danh</option>
                      <option value="PRESENT">Có mặt</option>
                      <option value="LATE">Đi muộn</option>
                      <option value="ABSENT">Vắng</option>
                      <option value="EXCUSED">Nghỉ có phép</option>
                    </select>
                  </div>
                ))
              )}

              {rightTab === 'results' && (
                progress.length === 0 ? (
                  <div className="t-sub t-small">Chưa có bài làm nào trong buổi học này.</div>
                ) : (
                  progress.map((pr) => {
                    const p = participants.find((x) => x.participant_key === pr.participant_key);
                    return (
                      <div key={pr.id} style={{ padding: 8, border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', fontSize: 13 }}>
                        <strong>{p?.display_name || pr.participant_key}</strong>
                        <div className="t-sub t-small tabular-nums">
                          Đúng {pr.correct_count}/{pr.total_count} · {fmtDateTime(pr.updated_at)}
                        </div>
                      </div>
                    );
                  })
                )
              )}

              {rightTab === 'notes' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <form onSubmit={saveNote} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <select className="t-input" value={noteType} onChange={(e) => setNoteType(e.target.value as 'PRIVATE_TEACHER' | 'SHARED_SUMMARY')}>
                      <option value="PRIVATE_TEACHER">Ghi chú riêng giáo viên</option>
                      <option value="SHARED_SUMMARY">Tóm tắt gửi học viên</option>
                    </select>
                    <textarea className="t-input" rows={3} value={noteBody} onChange={(e) => setNoteBody(e.target.value)} placeholder="Ghi chú buổi học…" />
                    <Btn small variant="primary" type="submit">Lưu ghi chú</Btn>
                  </form>
                  {notes.map((n) => (
                    <div key={n.id} style={{ padding: 8, border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', fontSize: 13 }}>
                      <div className="t-sub t-small">{n.note_type === 'SHARED_SUMMARY' ? 'Gửi học viên' : 'Riêng GV'} · {fmtDateTime(n.created_at)}</div>
                      <div style={{ marginTop: 4 }}>{n.body}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* QR & Join Code Modal */}
      {qrOpen && (
        <Modal
          title="Mời học viên tham gia buổi học"
          onClose={() => setQrOpen(false)}
          footer={
            <div className="t-actions">
              <Btn variant="secondary" onClick={async () => { await personalApi.updateSession(session.session_id, { is_locked: !session.is_locked }); await load(true); }}>
                {session.is_locked ? 'Mở khóa phòng' : 'Khóa nhận HV mới'}
              </Btn>
              <Btn variant="secondary" onClick={async () => { await personalApi.updateSession(session.session_id, { regenerate_join_code: true }); await load(true); }}>
                Đổi mã
              </Btn>
              <Btn variant="primary" onClick={() => setQrOpen(false)}>Đóng</Btn>
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '8px 0' }}>
            <QrCodeSvg value={joinUrl} size={200} />
            <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: '0.18em', color: 'var(--brand-ink)' }} className="tabular-nums">
              {session.join_code}
            </div>
            <div className="t-sub t-small" style={{ textAlign: 'center' }}>{joinUrl}</div>
            <Btn small variant="secondary" onClick={() => { navigator.clipboard?.writeText(joinUrl); toast({ tone: 'success', title: 'Đã sao chép đường dẫn tham gia' }); }}>
              Sao chép đường dẫn
            </Btn>
          </div>
        </Modal>
      )}

      {/* Add Content Modal */}
      {addOpen && (
        <AddContentModal
          sessionId={session.session_id}
          onClose={() => setAddOpen(false)}
          onAdded={async () => {
            setAddOpen(false);
            await load(true);
          }}
        />
      )}

      {/* End Session + Carry-over Modal */}
      {endOpen && (
        <EndSessionModal
          sessionId={session.session_id}
          sessionTitle={session.title}
          unfinished={unfinishedItems}
          onClose={() => setEndOpen(false)}
          onCompleted={async (targetSessionId) => {
            setEndOpen(false);
            await load(true);
            if (targetSessionId) nav(`/personal/sessions/${targetSessionId}/room`);
          }}
        />
      )}
    </div>
  );
};

const AddContentModal: React.FC<{ sessionId: string; onClose: () => void; onAdded: () => void }> = ({ sessionId, onClose, onAdded }) => {
  const toast = useToast();
  const [mode, setMode] = useState<'lesson' | 'activity'>('lesson');
  const [selected, setSelected] = useState<string[]>([]);
  const [actTitle, setActTitle] = useState('');
  const [actDuration, setActDuration] = useState('15');
  const [actNote, setActNote] = useState('');
  const lessonsReq = useAsync(() => personalApi.listLessons({}), []);

  const submit = async () => {
    try {
      if (mode === 'lesson') {
        if (selected.length === 0) return;
        await personalApi.addSessionItems(sessionId, selected.map((lid) => ({ lesson_id: lid, item_type: 'LESSON' })));
      } else {
        if (!actTitle.trim()) return;
        await personalApi.addSessionItems(sessionId, [{ item_type: 'ACTIVITY', title: actTitle.trim(), duration_minutes: Number(actDuration) || 15, teacher_note: actNote }]);
      }
      toast({ tone: 'success', title: 'Đã thêm nội dung vào buổi học' });
      onAdded();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được nội dung', detail: errMsg(ex) });
    }
  };

  return (
    <Modal
      title="Thêm nội dung vào buổi học"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>Hủy</Btn>
          <Btn variant="primary" onClick={() => void submit()}>Thêm vào buổi</Btn>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <SegmentedControl
          size="sm"
          ariaLabel="Loại nội dung thêm"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'lesson', label: 'Từ thư viện bài giảng' },
            { value: 'activity', label: 'Hoạt động tự do' },
          ]}
        />
        {mode === 'lesson' ? (
          <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {(lessonsReq.data?.items || []).map((l) => (
              <label key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 8, border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }}>
                <input type="checkbox" checked={selected.includes(l.id)} onChange={() => setSelected((p) => (p.includes(l.id) ? p.filter((x) => x !== l.id) : [...p, l.id]))} />
                <span style={{ flex: 1, fontWeight: 500 }}>{l.title}</span>
                <span className="t-sub t-small tabular-nums">{l.duration_minutes}p</span>
              </label>
            ))}
          </div>
        ) : (
          <div className="t-form-grid">
            <Field label="Tên hoạt động" required wide>
              <input className="t-input" value={actTitle} onChange={(e) => setActTitle(e.target.value)} placeholder="VD: Chữa đề Part 5" />
            </Field>
            <Field label="Thời lượng (phút)">
              <NumberInput className="t-input tabular-nums" value={actDuration} onChange={(e) => setActDuration(e.target.value)} />
            </Field>
            <Field label="Ghi chú riêng GV" wide>
              <textarea className="t-input" rows={2} value={actNote} onChange={(e) => setActNote(e.target.value)} />
            </Field>
          </div>
        )}
      </div>
    </Modal>
  );
};

const EndSessionModal: React.FC<{
  sessionId: string;
  sessionTitle: string;
  unfinished: SessionContentItem[];
  onClose: () => void;
  onCompleted: (newSessionId?: string) => void;
}> = ({ sessionId, sessionTitle, unfinished, onClose, onCompleted }) => {
  const toast = useToast();
  const [checked, setChecked] = useState<string[]>(unfinished.map((i) => i.id));
  const [carryMode, setCarryMode] = useState<'NONE' | 'NEW_UNSCHEDULED'>(unfinished.length > 0 ? 'NEW_UNSCHEDULED' : 'NONE');
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      await personalApi.transitionSession(sessionId, 'COMPLETED');
      let targetId: string | undefined;
      if (carryMode === 'NEW_UNSCHEDULED' && checked.length > 0) {
        const res = await personalApi.carryOverItems(sessionId, {
          item_ids: checked,
          new_session_title: `Tiếp theo: ${sessionTitle}`,
        });
        targetId = res.target_session_id;
        toast({ tone: 'success', title: `Đã kết thúc & chuyển ${res.moved_count} nội dung sang buổi mới` });
      } else {
        toast({ tone: 'success', title: 'Đã kết thúc buổi học' });
      }
      onCompleted(targetId);
    } catch (ex) {
      toast({ tone: 'error', title: 'Lỗi khi kết thúc buổi', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Kết thúc buổi học"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" loading={busy} onClick={() => void confirm()}>Xác nhận kết thúc</Btn>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {unfinished.length === 0 ? (
          <p className="t-sub" style={{ margin: 0 }}>Tất cả nội dung trong buổi đã được xử lý xong.</p>
        ) : (
          <>
            <p className="t-sub" style={{ margin: 0 }}>
              Còn <strong>{unfinished.length}</strong> nội dung chưa hoàn thành. Bạn có thể chuyển sang buổi học chưa xếp lịch tiếp theo (giữ nguyên lịch sử buổi cũ):
            </p>
            <SegmentedControl
              size="sm"
              ariaLabel="Xử lý nội dung chưa xong"
              value={carryMode}
              onChange={setCarryMode}
              options={[
                { value: 'NEW_UNSCHEDULED', label: 'Chuyển sang buổi mới' },
                { value: 'NONE', label: 'Giữ lại xử lý sau' },
              ]}
            />
            {carryMode === 'NEW_UNSCHEDULED' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {unfinished.map((it) => (
                  <label key={it.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                    <input type="checkbox" checked={checked.includes(it.id)} onChange={() => setChecked((p) => (p.includes(it.id) ? p.filter((x) => x !== it.id) : [...p, it.id]))} />
                    <span>{it.title}</span>
                  </label>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};
