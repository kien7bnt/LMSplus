import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BlockView } from '../../teaching/BlockRenderer';
import {
  ActionMenu,
  Btn,
  CodeChip,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  NumberInput,
  ProgressMeter,
  SearchInput,
  SegmentedControl,
  Tone,
  errMsg,
  fmtDateTime,
  normalizeViText,
  safeHref,
  useAsync,
  useToast,
} from '../../teaching/ui';
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconCheck,
  IconCopy,
  IconEdit,
  IconExternalLink,
  IconEye,
  IconEyeOff,
  IconLock,
  IconPlay,
  IconPlus,
  IconTrash,
  IconVideo,
} from '../../teaching/components/Icons';
import { FlexibleSessionItem, SessionContentItem, SessionParticipantItem, personalApi } from '../api';
import { QrCodeSvg } from '../QrCodeSvg';

const ITEM_TYPE_LABEL: Record<string, string> = {
  LESSON: 'Bài giảng',
  QUIZ: 'Trắc nghiệm',
  ASSIGNMENT: 'Bài tập',
  EXAM: 'Kiểm tra',
  VIDEO: 'Video',
  DOCUMENT: 'Tài liệu',
  LINK: 'Liên kết',
  NOTE: 'Ghi chú',
  ACTIVITY: 'Hoạt động',
};

const LIFECYCLE_META: Record<
  string,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'muted' }
> = {
  LIVE: { label: 'Đang diễn ra', tone: 'danger' },
  SCHEDULED: { label: 'Đã lên lịch', tone: 'info' },
  UNSCHEDULED: { label: 'Chưa xếp lịch', tone: 'warning' },
  COMPLETED: { label: 'Đã kết thúc', tone: 'success' },
  DRAFT: { label: 'Bản nháp', tone: 'muted' },
  CANCELLED: { label: 'Đã hủy', tone: 'muted' },
};

const TEACHING_STATUS_META: Record<
  string,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'muted' }
> = {
  COMPLETED: { label: 'Đã dạy', tone: 'success' },
  IN_PROGRESS: { label: 'Đang dạy', tone: 'info' },
  DEFERRED: { label: 'Chuyển sau', tone: 'warning' },
  SKIPPED: { label: 'Bỏ qua', tone: 'muted' },
  PENDING: { label: 'Chờ dạy', tone: 'muted' },
};

const ATTENDANCE_OPTIONS: Array<{
  value: SessionParticipantItem['attendance_status'];
  label: string;
  activeClass: string;
}> = [
  { value: 'PRESENT', label: 'Có mặt', activeClass: 'is-present' },
  { value: 'LATE', label: 'Muộn', activeClass: 'is-late' },
  { value: 'ABSENT', label: 'Vắng', activeClass: 'is-absent' },
  { value: 'EXCUSED', label: 'Có phép', activeClass: 'is-excused' },
];

function getInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const TeachingRoomPage: React.FC = () => {
  const { sessionId = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();

  const [session, setSession] = useState<FlexibleSessionItem | null>(null);
  const [items, setItems] = useState<SessionContentItem[]>([]);
  const [participants, setParticipants] = useState<SessionParticipantItem[]>([]);
  const [notes, setNotes] = useState<Array<{ id: string; note_type: string; body: string; created_at: string }>>([]);
  const [progress, setProgress] = useState<
    Array<{
      id: string;
      content_item_id: string;
      participant_key: string;
      correct_count: number;
      total_count: number;
      score: number | null;
      max_score: number | null;
      updated_at: string;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [presentationMode, setPresentationMode] = useState(false);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState<'students' | 'attendance' | 'results' | 'notes'>('students');
  const [qrOpen, setQrOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [noteBody, setNoteBody] = useState('');
  const [noteType, setNoteType] = useState<'PRIVATE_TEACHER' | 'SHARED_SUMMARY'>('PRIVATE_TEACHER');
  const [savingNote, setSavingNote] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Quick add participant in HV tab
  const [newStudentName, setNewStudentName] = useState('');
  const [addingStudent, setAddingStudent] = useState(false);

  // Inline teacher note editor for active content item
  const [editingTeacherNote, setEditingTeacherNote] = useState(false);
  const [teacherNoteDraft, setTeacherNoteDraft] = useState('');
  const [savingTeacherNote, setSavingTeacherNote] = useState(false);

  // Bulk attendance busy state
  const [markingAll, setMarkingAll] = useState(false);

  // Confirmations
  const [deleteItemTarget, setDeleteItemTarget] = useState<SessionContentItem | null>(null);
  const [removeParticipantTarget, setRemoveParticipantTarget] = useState<SessionParticipantItem | null>(null);
  const [confirmRegenCode, setConfirmRegenCode] = useState(false);

  const load = useCallback(
    async (silent = false) => {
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
    },
    [sessionId]
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // Lightweight polling while LIVE (compatible with serverless — no WebSocket needed)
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

  const activeItemId = session?.active_content_item_id || items[0]?.id || null;
  useEffect(() => {
    setEditingTeacherNote(false);
    setTeacherNoteDraft('');
  }, [activeItemId]);

  const existingLessonIds = useMemo(
    () => new Set(items.map((i) => i.lesson_id).filter((id): id is string => Boolean(id))),
    [items]
  );

  const approvedParticipants = useMemo(
    () => participants.filter((p) => p.status === 'APPROVED'),
    [participants]
  );

  const pendingParticipants = useMemo(
    () => participants.filter((p) => p.status === 'PENDING'),
    [participants]
  );

  const completedItemsCount = useMemo(
    () => items.filter((i) => i.teaching_status === 'COMPLETED').length,
    [items]
  );

  const totalPlannedMinutes = useMemo(
    () => items.reduce((sum, i) => sum + (Number(i.duration_minutes) || 0), 0),
    [items]
  );

  if (loading && !session) {
    return (
      <div className="t-page">
        <Loading rows={6} />
      </div>
    );
  }
  if (error || !session) {
    return (
      <div className="t-page">
        <ErrorState error={error} onRetry={() => void load(false)} />
      </div>
    );
  }

  const activeItem = items.find((i) => i.id === session.active_content_item_id) || items[0] || null;
  const activeIdx = activeItem ? items.findIndex((i) => i.id === activeItem.id) : -1;
  const joinUrl = `${window.location.origin}/join/${session.join_code || ''}`;
  const meetingHref = safeHref(session.meeting_url || session.room_or_link);
  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');
  const unfinishedItems = items.filter((i) => ['PENDING', 'IN_PROGRESS', 'DEFERRED'].includes(i.teaching_status));
  const onlineCount = approvedParticipants.filter((p) => p.is_online).length;
  const presentCount = approvedParticipants.filter((p) => p.attendance_status === 'PRESENT').length;
  const activeParticipantsCount = approvedParticipants.length + pendingParticipants.length;

  const copyText = async (value: string, labelText: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast({ tone: 'success', title: `Đã sao chép ${labelText}` });
    } catch {
      toast({ tone: 'info', title: value });
    }
  };

  const transition = async (target: 'LIVE' | 'COMPLETED' | 'UNSCHEDULED' | 'CANCELLED') => {
    try {
      await personalApi.transitionSession(session.session_id, target);
      toast({
        tone: 'success',
        title:
          target === 'LIVE'
            ? 'Đã bắt đầu buổi học'
            : target === 'COMPLETED'
              ? 'Đã kết thúc buổi học'
              : 'Đã cập nhật trạng thái',
      });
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

  const completeAndAdvance = async () => {
    if (!activeItem || activeIdx >= items.length - 1) return;
    await patchItem(activeItem.id, { teaching_status: 'COMPLETED' });
    await selectItem(items[activeIdx + 1].id);
  };

  const saveTeacherNote = async () => {
    if (!activeItem) return;
    setSavingTeacherNote(true);
    try {
      await personalApi.updateSessionItem(session.session_id, activeItem.id, {
        teacher_note: teacherNoteDraft.trim(),
      });
      setEditingTeacherNote(false);
      toast({ tone: 'success', title: 'Đã lưu ghi chú mục' });
      await load(true);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được ghi chú', detail: errMsg(ex) });
    } finally {
      setSavingTeacherNote(false);
    }
  };

  const moveItem = async (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[idx], next[target]] = [next[target], next[idx]];
    setItems(next);
    try {
      await personalApi.reorderSessionItems(
        session.session_id,
        next.map((x) => x.id)
      );
    } catch {
      void load(true);
    }
  };

  const confirmDeleteItem = async () => {
    if (!deleteItemTarget) return;
    await personalApi.deleteSessionItem(session.session_id, deleteItemTarget.id);
    toast({ tone: 'success', title: 'Đã xóa nội dung khỏi buổi học', detail: deleteItemTarget.title });
    setDeleteItemTarget(null);
    await load(true);
  };

  const addQuickStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newStudentName.trim();
    if (!name) return;
    setAddingStudent(true);
    try {
      await personalApi.addParticipant(session.session_id, { display_name: name });
      setNewStudentName('');
      toast({ tone: 'success', title: `Đã thêm ${name}` });
      await load(true);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được học viên', detail: errMsg(ex) });
    } finally {
      setAddingStudent(false);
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

  const confirmRemoveParticipant = async () => {
    if (!removeParticipantTarget) return;
    await personalApi.updateParticipant(session.session_id, removeParticipantTarget.id, { status: 'REMOVED' });
    toast({ tone: 'success', title: `Đã mời ${removeParticipantTarget.display_name} ra khỏi phòng` });
    setRemoveParticipantTarget(null);
    await load(true);
  };

  const markAllPresent = async () => {
    const targets = approvedParticipants.filter((p) => p.attendance_status !== 'PRESENT');
    if (targets.length === 0) return;
    setMarkingAll(true);
    try {
      await Promise.all(
        targets.map((p) =>
          personalApi.updateParticipant(session.session_id, p.id, { attendance_status: 'PRESENT' })
        )
      );
      toast({ tone: 'success', title: `Đã điểm danh có mặt cho ${targets.length} học viên` });
      await load(true);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không điểm danh hàng loạt được', detail: errMsg(ex) });
    } finally {
      setMarkingAll(false);
    }
  };

  const saveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    setSavingNote(true);
    try {
      await personalApi.addSessionNote(session.session_id, { body: noteBody.trim(), note_type: noteType });
      setNoteBody('');
      toast({ tone: 'success', title: 'Đã lưu ghi chú buổi học' });
      await load(true);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được ghi chú', detail: errMsg(ex) });
    } finally {
      setSavingNote(false);
    }
  };

  const confirmRegenerateCode = async () => {
    await personalApi.updateSession(session.session_id, { regenerate_join_code: true });
    toast({ tone: 'success', title: 'Đã cấp mã tham gia mới' });
    setConfirmRegenCode(false);
    await load(true);
  };

  const stripPresentationAnswers = (block: Record<string, unknown>) => {
    if (!presentationMode) return block;
    const content =
      block.content && typeof block.content === 'object' ? { ...(block.content as Record<string, unknown>) } : {};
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

  const lifecycleMeta = LIFECYCLE_META[session.lifecycle_status] || {
    label: session.lifecycle_status,
    tone: 'muted' as const,
  };
  const stageBodyText = activeItem
    ? String(
        (activeItem.content as { body?: string; description?: string })?.body ||
          (activeItem.content as { description?: string })?.description ||
          ''
      ).trim()
    : '';

  return (
    <div className="p-room">
      {/* Room Header */}
      <header className="p-room-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 280px' }}>
          <Link to="/personal/sessions" className="t-btn t-btn--ghost t-btn--small">
            <IconArrowLeft size={14} /> Buổi học
          </Link>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 420 }}>
                {session.title}
              </strong>
              {session.lifecycle_status === 'LIVE' ? (
                <span className="p-room-live-pill tabular-nums">
                  <span className="p-cal-live-dot" aria-hidden="true" />
                  LIVE {mm}:{ss}
                </span>
              ) : (
                <Tone tone={lifecycleMeta.tone}>{lifecycleMeta.label}</Tone>
              )}
            </div>
            <div
              className="t-small t-muted tabular-nums"
              style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}
            >
              <span>
                {approvedParticipants.length} học viên ({onlineCount} online)
              </span>
              {pendingParticipants.length > 0 && (
                <button
                  type="button"
                  className="p-ses-code-btn"
                  onClick={() => {
                    setRightOpen(true);
                    setRightTab('students');
                  }}
                >
                  <Tone tone="warning">{pendingParticipants.length} chờ duyệt</Tone>
                </button>
              )}
              {session.join_code && (
                <button
                  type="button"
                  className="p-ses-code-btn"
                  title="Bấm để sao chép mã tham gia"
                  onClick={() => void copyText(session.join_code!, `mã ${session.join_code}`)}
                >
                  <CodeChip>
                    {session.is_locked && <IconLock size={11} />}
                    {session.is_locked ? ' ' : ''}Mã: {session.join_code}
                  </CodeChip>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="t-actions" style={{ flexWrap: 'wrap' }}>
          {meetingHref && (
            <a href={meetingHref} target="_blank" rel="noreferrer" className="t-btn t-btn--secondary t-btn--small">
              <IconVideo size={14} /> Phòng họp <IconExternalLink size={11} />
            </a>
          )}
          <Btn small variant="secondary" onClick={() => setQrOpen(true)}>
            Mã &amp; QR
          </Btn>
          <Btn
            small
            variant={presentationMode ? 'primary' : 'secondary'}
            icon={presentationMode ? <IconEyeOff size={14} /> : <IconEye size={14} />}
            onClick={() => setPresentationMode((m) => !m)}
          >
            {presentationMode ? 'Thoát trình chiếu' : 'Trình chiếu'}
          </Btn>
          {!presentationMode && (
            <>
              <Btn small variant="ghost" onClick={() => setLeftOpen((o) => !o)}>
                {leftOpen ? 'Ẩn mục lục' : 'Mục lục'}
              </Btn>
              <Btn small variant="ghost" onClick={() => setRightOpen((o) => !o)}>
                {rightOpen ? 'Ẩn bảng phải' : 'Bảng phải'}
              </Btn>
            </>
          )}
          {['DRAFT', 'UNSCHEDULED', 'SCHEDULED'].includes(session.lifecycle_status) && (
            <Btn small variant="primary" icon={<IconPlay size={13} />} onClick={() => void transition('LIVE')}>
              Bắt đầu dạy
            </Btn>
          )}
          {session.lifecycle_status === 'LIVE' && (
            <Btn small variant="danger" onClick={() => setEndOpen(true)}>
              Kết thúc buổi
            </Btn>
          )}
        </div>
      </header>

      {presentationMode && (
        <div className="p-room-present-bar" role="status">
          <span>
            Chế độ trình chiếu — đáp án câu hỏi, ghi chú riêng của giáo viên và hai thanh bên đang được ẩn.
          </span>
          <Btn small variant="secondary" onClick={() => setPresentationMode(false)}>
            Thoát trình chiếu
          </Btn>
        </div>
      )}

      {/* 3-Column Teaching Area */}
      <div className="p-room-body">
        {/* Left Rail: Content Agenda */}
        {!presentationMode && leftOpen && (
          <aside className="p-room-left" aria-label="Mục lục nội dung buổi học">
            <div className="p-room-left__head">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 13.5 }}>Nội dung buổi ({items.length})</strong>
                <Btn small variant="primary" icon={<IconPlus size={13} />} onClick={() => setAddOpen(true)}>
                  Thêm
                </Btn>
              </div>
              {items.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <ProgressMeter
                    value={completedItemsCount}
                    total={items.length}
                    label={`Đã dạy ${completedItemsCount}/${items.length} mục`}
                  />
                  <div className="t-small t-muted tabular-nums">
                    Đã dạy {completedItemsCount}/{items.length} mục · Tổng {totalPlannedMinutes} phút
                  </div>
                </div>
              )}
            </div>

            <div className="p-room-left__list">
              {items.length === 0 ? (
                <EmptyState
                  title="Chưa có nội dung"
                  text="Gắn bài giảng hoặc hoạt động tự do ngay cả khi đang dạy."
                  action={
                    <Btn small variant="primary" icon={<IconPlus size={13} />} onClick={() => setAddOpen(true)}>
                      Thêm nội dung
                    </Btn>
                  }
                />
              ) : (
                items.map((it, idx) => {
                  const isActive = activeItem?.id === it.id;
                  const isDone = it.teaching_status === 'COMPLETED';
                  const isOpenHv = it.visibility_status === 'OPEN';
                  return (
                    <div
                      key={it.id}
                      className={`p-room-item${isActive ? ' is-active' : ''}${isDone ? ' is-done' : ''}`}
                    >
                      <button
                        type="button"
                        className="p-room-item__select"
                        onClick={() => void selectItem(it.id)}
                      >
                        <span className="p-room-item__num tabular-nums">
                          {isDone ? <IconCheck size={12} /> : idx + 1}
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.35 }}>{it.title}</div>
                          <div className="p-ses-cell-sub tabular-nums">
                            {ITEM_TYPE_LABEL[it.item_type] || it.item_type} · {it.duration_minutes}p ·{' '}
                            {isOpenHv ? 'Đang mở HV' : 'Đang ẩn'}
                          </div>
                        </div>
                      </button>

                      <div className="p-room-item__foot">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Btn
                            small
                            variant={isOpenHv ? 'secondary' : 'ghost'}
                            icon={isOpenHv ? <IconEyeOff size={12} /> : <IconEye size={12} />}
                            onClick={() =>
                              void patchItem(it.id, { visibility_status: isOpenHv ? 'HIDDEN' : 'OPEN' })
                            }
                          >
                            {isOpenHv ? 'Ẩn HV' : 'Mở HV'}
                          </Btn>
                          <Btn
                            small
                            variant="ghost"
                            icon={<IconCheck size={12} />}
                            onClick={() =>
                              void patchItem(it.id, { teaching_status: isDone ? 'PENDING' : 'COMPLETED' })
                            }
                          >
                            {isDone ? 'Hoàn tác' : 'Xong'}
                          </Btn>
                        </div>
                        <ActionMenu
                          label={`Thao tác cho ${it.title}`}
                          items={[
                            {
                              id: 'up',
                              label: 'Đưa lên',
                              icon: <IconArrowUp size={14} />,
                              disabled: idx === 0,
                              onClick: () => void moveItem(idx, -1),
                            },
                            {
                              id: 'down',
                              label: 'Đưa xuống',
                              icon: <IconArrowDown size={14} />,
                              disabled: idx === items.length - 1,
                              onClick: () => void moveItem(idx, 1),
                            },
                            {
                              id: 'delete',
                              label: 'Xóa khỏi buổi',
                              icon: <IconTrash size={14} />,
                              tone: 'danger',
                              onClick: () => setDeleteItemTarget(it),
                            },
                          ]}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Center Stage */}
        <main className="p-room-stage">
          {!activeItem ? (
            <div className="p-room-stage__scroll">
              <EmptyState
                title="Phòng dạy đã sẵn sàng"
                text="Gắn bài giảng từ thư viện hoặc chiếu mã QR để học viên tham gia ngay."
                action={
                  <div className="t-actions">
                    <Btn variant="secondary" onClick={() => setQrOpen(true)}>
                      Hiện mã QR
                    </Btn>
                    <Btn variant="primary" icon={<IconPlus size={14} />} onClick={() => setAddOpen(true)}>
                      Thêm nội dung
                    </Btn>
                  </div>
                }
              />
            </div>
          ) : (
            <>
              <div className="p-room-stage__scroll">
                <div className="p-room-stage__inner">
                  <div className="p-room-stage__card">
                    {/* Eyebrow metadata */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <CodeChip>
                        Mục {activeIdx + 1}/{items.length}
                      </CodeChip>
                      <Tone tone="info">{ITEM_TYPE_LABEL[activeItem.item_type] || activeItem.item_type}</Tone>
                      <Tone tone={TEACHING_STATUS_META[activeItem.teaching_status]?.tone || 'muted'}>
                        {TEACHING_STATUS_META[activeItem.teaching_status]?.label || activeItem.teaching_status}
                      </Tone>
                      <Tone tone={activeItem.visibility_status === 'OPEN' ? 'success' : 'muted'}>
                        {activeItem.visibility_status === 'OPEN' ? 'Học viên đang xem' : 'Đang ẩn với học viên'}
                      </Tone>
                      <span className="t-small t-muted tabular-nums">
                        {activeItem.duration_minutes} phút
                        {activeItem.lesson_version_number ? ` · v${activeItem.lesson_version_number}` : ''}
                      </span>
                    </div>

                    {/* Title row */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <h2 style={{ margin: 0, fontSize: 20, lineHeight: 1.35, flex: '1 1 280px' }}>
                        {activeItem.title}
                      </h2>
                      <div className="t-actions" style={{ flexWrap: 'wrap' }}>
                        {!presentationMode && activeItem.lesson_id && (
                          <Link
                            className="t-btn t-btn--ghost t-btn--small"
                            to={`/personal/lessons/${activeItem.lesson_id}`}
                          >
                            <IconEdit size={13} /> Soạn bài
                          </Link>
                        )}
                        <Btn
                          small
                          variant={activeItem.visibility_status === 'OPEN' ? 'secondary' : 'primary'}
                          icon={activeItem.visibility_status === 'OPEN' ? <IconEyeOff size={13} /> : <IconEye size={13} />}
                          onClick={() =>
                            void patchItem(activeItem.id, {
                              visibility_status: activeItem.visibility_status === 'OPEN' ? 'HIDDEN' : 'OPEN',
                            })
                          }
                        >
                          {activeItem.visibility_status === 'OPEN' ? 'Ẩn khỏi học viên' : 'Mở cho học viên'}
                        </Btn>
                      </div>
                    </div>

                    {/* Inline Teacher Note (hidden in presentation mode) */}
                    {!presentationMode && (
                      editingTeacherNote ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <textarea
                            className="t-input"
                            rows={2}
                            value={teacherNoteDraft}
                            onChange={(e) => setTeacherNoteDraft(e.target.value)}
                            placeholder="Ghi chú riêng cho mục này (sẽ ẩn khi trình chiếu)…"
                            autoFocus
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                            <Btn small variant="ghost" onClick={() => setEditingTeacherNote(false)} disabled={savingTeacherNote}>
                              Hủy
                            </Btn>
                            <Btn small variant="primary" loading={savingTeacherNote} onClick={() => void saveTeacherNote()}>
                              Lưu ghi chú mục
                            </Btn>
                          </div>
                        </div>
                      ) : activeItem.teacher_note ? (
                        <div
                          className="p-room-teacher-note"
                          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}
                        >
                          <span>
                            <strong>Ghi chú GV (ẩn khi trình chiếu):</strong> {activeItem.teacher_note}
                          </span>
                          <Btn
                            small
                            variant="ghost"
                            icon={<IconEdit size={12} />}
                            onClick={() => {
                              setTeacherNoteDraft(activeItem.teacher_note || '');
                              setEditingTeacherNote(true);
                            }}
                          >
                            Sửa
                          </Btn>
                        </div>
                      ) : (
                        <div>
                          <Btn
                            small
                            variant="ghost"
                            icon={<IconPlus size={12} />}
                            onClick={() => {
                              setTeacherNoteDraft('');
                              setEditingTeacherNote(true);
                            }}
                          >
                            Thêm ghi chú giảng dạy cho mục này
                          </Btn>
                        </div>
                      )
                    )}

                    {/* Content Blocks */}
                    {activeItem.blocks && activeItem.blocks.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        {activeItem.blocks.map((b) => (
                          <BlockView
                            key={b.id}
                            block={
                              stripPresentationAnswers(b as unknown as Record<string, unknown>) as unknown as Parameters<
                                typeof BlockView
                              >[0]['block']
                            }
                          />
                        ))}
                      </div>
                    ) : stageBodyText ? (
                      <div style={{ fontSize: 14.5, lineHeight: 1.65, color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                        {stageBodyText}
                      </div>
                    ) : (
                      <EmptyState
                        title="Chưa có khối nội dung chi tiết"
                        text="Bạn có thể giảng trực tiếp kết hợp chia sẻ màn hình, hoặc mở trình soạn để thêm nội dung bài giảng."
                        action={
                          activeItem.lesson_id && !presentationMode ? (
                            <Link
                              className="t-btn t-btn--secondary t-btn--small"
                              to={`/personal/lessons/${activeItem.lesson_id}`}
                            >
                              <IconEdit size={13} /> Mở trình soạn bài giảng
                            </Link>
                          ) : undefined
                        }
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Docked Bottom Stage Bar */}
              <div className="p-room-stage__dock">
                <div className="p-room-stage__dock-inner">
                  <Btn
                    small
                    variant="secondary"
                    icon={<IconArrowLeft size={13} />}
                    disabled={activeIdx <= 0}
                    onClick={() => activeIdx > 0 && void selectItem(items[activeIdx - 1].id)}
                  >
                    Nội dung trước
                  </Btn>

                  <Btn
                    small
                    variant={activeItem.teaching_status === 'COMPLETED' ? 'ghost' : 'secondary'}
                    icon={<IconCheck size={13} />}
                    onClick={() =>
                      void patchItem(activeItem.id, {
                        teaching_status: activeItem.teaching_status === 'COMPLETED' ? 'PENDING' : 'COMPLETED',
                      })
                    }
                  >
                    {activeItem.teaching_status === 'COMPLETED' ? 'Hoàn tác đã dạy' : 'Đánh dấu đã dạy'}
                  </Btn>

                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    {activeIdx < items.length - 1 && activeItem.teaching_status !== 'COMPLETED' && (
                      <Btn small variant="secondary" onClick={() => void completeAndAdvance()}>
                        Xong &amp; Tiếp
                      </Btn>
                    )}
                    <Btn
                      small
                      variant="primary"
                      disabled={activeIdx >= items.length - 1}
                      onClick={() => activeIdx < items.length - 1 && void selectItem(items[activeIdx + 1].id)}
                    >
                      Nội dung tiếp <IconArrowRight size={13} />
                    </Btn>
                  </div>
                </div>
              </div>
            </>
          )}
        </main>

        {/* Right Panel */}
        {!presentationMode && rightOpen && (
          <aside className="p-room-right" aria-label="Bảng điều khiển lớp học">
            <div className="p-room-right__tabs">
              <SegmentedControl<'students' | 'attendance' | 'results' | 'notes'>
                size="sm"
                fullWidth
                ariaLabel="Tab bảng điều khiển"
                value={rightTab}
                onChange={setRightTab}
                options={[
                  { value: 'students', label: 'HV', count: activeParticipantsCount },
                  { value: 'attendance', label: 'Điểm danh' },
                  { value: 'results', label: 'Kết quả', count: progress.length > 0 ? progress.length : undefined },
                  { value: 'notes', label: 'Ghi chú', count: notes.length > 0 ? notes.length : undefined },
                ]}
              />
            </div>

            <div className="p-room-right__body">
              {rightTab === 'students' && (
                <>
                  <form onSubmit={(e) => void addQuickStudent(e)} style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="t-input"
                      value={newStudentName}
                      onChange={(e) => setNewStudentName(e.target.value)}
                      placeholder="Thêm tên học viên…"
                      aria-label="Thêm học viên vào buổi học"
                    />
                    <Btn
                      small
                      variant="secondary"
                      type="submit"
                      loading={addingStudent}
                      disabled={!newStudentName.trim()}
                      icon={<IconPlus size={13} />}
                    >
                      Thêm
                    </Btn>
                  </form>

                  {pendingParticipants.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="t-small" style={{ fontWeight: 700, color: 'var(--status-warning)' }}>
                        Chờ duyệt ({pendingParticipants.length})
                      </div>
                      {pendingParticipants.map((p) => (
                        <div key={p.id} className="p-cls-drawer-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span className="p-stu-avatar p-stu-avatar--warn" aria-hidden="true">
                              {getInitials(p.display_name)}
                            </span>
                            <strong style={{ fontSize: 13 }}>{p.display_name}</strong>
                          </div>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                            <Btn small variant="ghost" onClick={() => void updateParticipant(p.id, { status: 'REJECTED' })}>
                              Từ chối
                            </Btn>
                            <Btn small variant="primary" onClick={() => void updateParticipant(p.id, { status: 'APPROVED' })}>
                              Duyệt
                            </Btn>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {approvedParticipants.length === 0 && pendingParticipants.length === 0 ? (
                    <div className="p-room-onboard-box">
                      <QrCodeSvg value={joinUrl} size={136} />
                      {session.join_code && <CodeChip>{session.join_code}</CodeChip>}
                      <div className="t-small t-muted">
                        Quét QR hoặc gửi link để học viên vào lớp ngay.
                      </div>
                      <Btn
                        small
                        variant="secondary"
                        icon={<IconCopy size={13} />}
                        onClick={() => void copyText(joinUrl, 'đường dẫn tham gia')}
                      >
                        Sao chép link mời
                      </Btn>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {approvedParticipants.map((p) => (
                        <div key={p.id} className="p-cls-drawer-row">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            <span className="p-stu-avatar" aria-hidden="true">
                              {getInitials(p.display_name)}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                                {p.display_name}
                              </div>
                              <div style={{ marginTop: 2 }}>
                                <Tone tone={p.is_online ? 'success' : 'muted'}>
                                  {p.is_online ? 'Online' : p.participant_role === 'GUEST' ? 'Khách' : 'Offline'}
                                </Tone>
                              </div>
                            </div>
                          </div>
                          <Btn
                            small
                            variant="ghost"
                            onClick={() => setRemoveParticipantTarget(p)}
                          >
                            Mời ra
                          </Btn>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {rightTab === 'attendance' && (
                approvedParticipants.length === 0 ? (
                  <EmptyState
                    title="Chưa có học viên"
                    text="Mời hoặc thêm học viên ở tab HV trước khi điểm danh."
                  />
                ) : (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span className="t-small t-muted tabular-nums">
                        Có mặt <strong>{presentCount}/{approvedParticipants.length}</strong>
                      </span>
                      <Btn
                        small
                        variant="secondary"
                        icon={<IconCheck size={12} />}
                        loading={markingAll}
                        disabled={presentCount === approvedParticipants.length}
                        onClick={() => void markAllPresent()}
                      >
                        Có mặt tất cả
                      </Btn>
                    </div>
                    {approvedParticipants.map((p) => (
                      <div
                        key={p.id}
                        style={{
                          padding: 10,
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <strong style={{ fontSize: 13 }}>{p.display_name}</strong>
                        <div className="p-room-att-grid" role="group" aria-label={`Điểm danh ${p.display_name}`}>
                          {ATTENDANCE_OPTIONS.map((opt) => {
                            const active = p.attendance_status === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                aria-pressed={active}
                                className={`p-room-att-btn${active ? ` ${opt.activeClass}` : ''}`}
                                onClick={() =>
                                  void updateParticipant(p.id, {
                                    attendance_status: active ? 'NOT_MARKED' : opt.value,
                                  })
                                }
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </>
                )
              )}

              {rightTab === 'results' && (
                progress.length === 0 ? (
                  <EmptyState
                    title="Chưa có bài làm"
                    text="Kết quả câu hỏi tương tác của học viên sẽ cập nhật trực tiếp tại đây."
                  />
                ) : (
                  progress.map((pr) => {
                    const p = participants.find((x) => x.participant_key === pr.participant_key);
                    const contentItem = items.find((i) => i.id === pr.content_item_id);
                    return (
                      <div
                        key={pr.id}
                        style={{
                          padding: 10,
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                          fontSize: 13,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <strong>{p?.display_name || pr.participant_key}</strong>
                          {pr.score !== null && (
                            <CodeChip>
                              {pr.score}
                              {pr.max_score ? `/${pr.max_score}` : ''}đ
                            </CodeChip>
                          )}
                        </div>
                        {contentItem && <div className="t-small t-muted">{contentItem.title}</div>}
                        <ProgressMeter
                          value={pr.correct_count}
                          total={Math.max(1, pr.total_count)}
                          label={`Đúng ${pr.correct_count}/${pr.total_count}`}
                        />
                        <div className="t-small t-muted tabular-nums">{fmtDateTime(pr.updated_at)}</div>
                      </div>
                    );
                  })
                )
              )}

              {rightTab === 'notes' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <form onSubmit={(e) => void saveNote(e)} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <SegmentedControl<'PRIVATE_TEACHER' | 'SHARED_SUMMARY'>
                      size="sm"
                      fullWidth
                      ariaLabel="Loại ghi chú"
                      value={noteType}
                      onChange={setNoteType}
                      options={[
                        { value: 'PRIVATE_TEACHER', label: 'Riêng giáo viên' },
                        { value: 'SHARED_SUMMARY', label: 'Gửi học viên' },
                      ]}
                    />
                    <textarea
                      className="t-input"
                      rows={3}
                      value={noteBody}
                      onChange={(e) => setNoteBody(e.target.value)}
                      placeholder="Ghi chú buổi học…"
                    />
                    <Btn small variant="primary" type="submit" loading={savingNote} disabled={!noteBody.trim()}>
                      Lưu ghi chú
                    </Btn>
                  </form>

                  {notes.length === 0 ? (
                    <div className="t-small t-muted" style={{ textAlign: 'center', padding: '8px 0' }}>
                      Chưa có ghi chú nào cho buổi học này.
                    </div>
                  ) : (
                    notes.map((n) => (
                      <div
                        key={n.id}
                        style={{
                          padding: 10,
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: 13,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                          <Tone tone={n.note_type === 'SHARED_SUMMARY' ? 'info' : 'muted'}>
                            {n.note_type === 'SHARED_SUMMARY' ? 'Gửi học viên' : 'Riêng GV'}
                          </Tone>
                          <span className="t-small t-muted tabular-nums">{fmtDateTime(n.created_at)}</span>
                        </div>
                        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{n.body}</div>
                      </div>
                    ))
                  )}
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
            <div className="t-actions" style={{ flexWrap: 'wrap' }}>
              <Btn
                variant="secondary"
                onClick={async () => {
                  await personalApi.updateSession(session.session_id, { is_locked: !session.is_locked });
                  await load(true);
                }}
              >
                {session.is_locked ? 'Mở khóa phòng' : 'Khóa nhận HV mới'}
              </Btn>
              <Btn variant="secondary" onClick={() => setConfirmRegenCode(true)}>
                Đổi mã
              </Btn>
              <Btn variant="primary" onClick={() => setQrOpen(false)}>
                Đóng
              </Btn>
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '8px 0' }}>
            <QrCodeSvg value={joinUrl} size={216} />
            <div
              style={{ fontSize: 28, fontWeight: 800, letterSpacing: '0.18em', color: 'var(--brand-ink)' }}
              className="tabular-nums"
            >
              {session.join_code}
            </div>
            <Tone tone={session.is_locked ? 'warning' : 'success'}>
              {session.is_locked ? 'Phòng đang khóa nhận HV mới' : 'Đang mở nhận học viên'}
            </Tone>
            <div className="t-small t-muted" style={{ textAlign: 'center', wordBreak: 'break-all' }}>
              {joinUrl}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Btn
                small
                variant="secondary"
                icon={<IconCopy size={13} />}
                onClick={() => void copyText(session.join_code || '', `mã ${session.join_code}`)}
              >
                Sao chép mã
              </Btn>
              <Btn
                small
                variant="secondary"
                icon={<IconCopy size={13} />}
                onClick={() => void copyText(joinUrl, 'đường dẫn tham gia')}
              >
                Sao chép đường dẫn
              </Btn>
            </div>
          </div>
        </Modal>
      )}

      {/* Add Content Modal */}
      {addOpen && (
        <AddContentModal
          sessionId={session.session_id}
          existingLessonIds={existingLessonIds}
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

      {/* Confirm delete session item */}
      {deleteItemTarget && (
        <ConfirmDialog
          title="Xóa nội dung khỏi buổi học?"
          message={`Mục "${deleteItemTarget.title}" sẽ được gỡ khỏi kế hoạch buổi học này (bài giảng gốc trong thư viện vẫn giữ nguyên).`}
          confirmLabel="Xóa khỏi buổi"
          danger
          onConfirm={confirmDeleteItem}
          onCancel={() => setDeleteItemTarget(null)}
        />
      )}

      {/* Confirm remove participant */}
      {removeParticipantTarget && (
        <ConfirmDialog
          title="Mời học viên ra khỏi phòng?"
          message={`Học viên "${removeParticipantTarget.display_name}" sẽ bị ngắt khỏi buổi học này.`}
          confirmLabel="Mời ra"
          danger
          onConfirm={confirmRemoveParticipant}
          onCancel={() => setRemoveParticipantTarget(null)}
        />
      )}

      {/* Confirm regenerate join code */}
      {confirmRegenCode && (
        <ConfirmDialog
          title="Cấp lại mã tham gia mới?"
          message="Mã tham gia và mã QR hiện tại sẽ không còn hiệu lực. Học viên mới sẽ cần quét hoặc nhập mã mới."
          confirmLabel="Đổi mã"
          danger
          onConfirm={confirmRegenerateCode}
          onCancel={() => setConfirmRegenCode(false)}
        />
      )}
    </div>
  );
};

const AddContentModal: React.FC<{
  sessionId: string;
  existingLessonIds: Set<string>;
  onClose: () => void;
  onAdded: () => void;
}> = ({ sessionId, existingLessonIds, onClose, onAdded }) => {
  const toast = useToast();
  const [mode, setMode] = useState<'lesson' | 'activity'>('lesson');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [actTitle, setActTitle] = useState('');
  const [actDuration, setActDuration] = useState('15');
  const [actNote, setActNote] = useState('');
  const [saving, setSaving] = useState(false);
  const lessonsReq = useAsync(() => personalApi.listLessons({}), []);

  const lessons = lessonsReq.data?.items || [];
  const filteredLessons = useMemo(() => {
    const nq = normalizeViText(q);
    if (!nq) return lessons;
    return lessons.filter((l) =>
      normalizeViText(`${l.title} ${l.code} ${l.subject_label || ''} ${l.topic_label || ''}`).includes(nq)
    );
  }, [lessons, q]);

  const submit = async () => {
    setSaving(true);
    try {
      if (mode === 'lesson') {
        if (selected.length === 0) {
          setSaving(false);
          return;
        }
        await personalApi.addSessionItems(
          sessionId,
          selected.map((lid) => ({ lesson_id: lid, item_type: 'LESSON' }))
        );
      } else {
        if (!actTitle.trim()) {
          setSaving(false);
          return;
        }
        await personalApi.addSessionItems(sessionId, [
          {
            item_type: 'ACTIVITY',
            title: actTitle.trim(),
            duration_minutes: Math.max(5, Number(actDuration) || 15),
            teacher_note: actNote.trim(),
          },
        ]);
      }
      toast({ tone: 'success', title: 'Đã thêm nội dung vào buổi học' });
      onAdded();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được nội dung', detail: errMsg(ex) });
      setSaving(false);
    }
  };

  const canSubmit = mode === 'lesson' ? selected.length > 0 : Boolean(actTitle.trim());

  return (
    <Modal
      title="Thêm nội dung vào buổi học"
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={saving}>
            Hủy
          </Btn>
          <Btn variant="primary" loading={saving} disabled={!canSubmit} onClick={() => void submit()}>
            {mode === 'lesson' && selected.length > 0 ? `Thêm (${selected.length})` : 'Thêm vào buổi'}
          </Btn>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <SegmentedControl
          size="sm"
          fullWidth
          ariaLabel="Loại nội dung thêm"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'lesson', label: 'Từ thư viện bài giảng' },
            { value: 'activity', label: 'Hoạt động tự do' },
          ]}
        />
        {mode === 'lesson' ? (
          <>
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Tìm tên, mã bài giảng, môn học…"
              label="Tìm bài giảng"
            />
            {lessonsReq.loading && !lessonsReq.data ? (
              <Loading rows={3} />
            ) : filteredLessons.length === 0 ? (
              <EmptyState title="Không tìm thấy bài giảng" text="Thử từ khóa khác hoặc tạo hoạt động tự do." />
            ) : (
              <div className="p-ses-lesson-pick" style={{ maxHeight: 280 }}>
                {filteredLessons.map((l) => {
                  const checked = selected.includes(l.id);
                  const alreadyIn = existingLessonIds.has(l.id);
                  return (
                    <label
                      key={l.id}
                      className={`p-ses-lesson-pick__row${checked ? ' is-selected' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelected((p) => (p.includes(l.id) ? p.filter((x) => x !== l.id) : [...p, l.id]))
                        }
                      />
                      <span style={{ flex: 1, minWidth: 0, fontWeight: checked ? 600 : 400 }}>{l.title}</span>
                      {alreadyIn && <Tone tone="muted">Đã gắn</Tone>}
                      <span className="t-small t-muted tabular-nums">{l.duration_minutes}p</span>
                    </label>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <div className="t-form-grid">
            <Field label="Tên hoạt động" required wide>
              <input
                className="t-input"
                value={actTitle}
                onChange={(e) => setActTitle(e.target.value)}
                placeholder="VD: Chữa đề Part 5"
                autoFocus
              />
            </Field>
            <Field label="Thời lượng (phút)">
              <NumberInput
                className="t-input tabular-nums"
                allowDecimal={false}
                min={5}
                value={actDuration}
                onChange={(e) => setActDuration(e.target.value)}
              />
            </Field>
            <Field label="Ghi chú riêng GV" wide>
              <textarea
                className="t-input"
                rows={2}
                value={actNote}
                onChange={(e) => setActNote(e.target.value)}
                placeholder="Ghi chú này sẽ tự ẩn khi bật chế độ trình chiếu…"
              />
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
          <Btn variant="secondary" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="danger" loading={busy} onClick={() => void confirm()}>
            Xác nhận kết thúc
          </Btn>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {unfinished.length === 0 ? (
          <p className="t-sub" style={{ margin: 0 }}>
            Tất cả nội dung trong buổi đã được xử lý xong.
          </p>
        ) : (
          <>
            <p className="t-sub" style={{ margin: 0 }}>
              Còn <strong>{unfinished.length}</strong> nội dung chưa hoàn thành. Bạn có thể chuyển sang buổi học chưa xếp
              lịch tiếp theo (giữ nguyên lịch sử buổi cũ):
            </p>
            <SegmentedControl
              size="sm"
              fullWidth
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
                    <input
                      type="checkbox"
                      checked={checked.includes(it.id)}
                      onChange={() =>
                        setChecked((p) => (p.includes(it.id) ? p.filter((x) => x !== it.id) : [...p, it.id]))
                      }
                    />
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
