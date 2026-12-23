/**
 * Diễn đàn Thảo luận phong cách Facebook — Newsfeed căn giữa,
 * thanh đăng bài "Bạn đang nghĩ gì?", thả 6 cảm xúc (hover/focus/click) cho cả bài viết lẫn bình luận,
 * bình luận lồng nhau 2 cấp ngay dưới bài viết, hỗ trợ ảnh đính kèm URL & công thức LaTeX,
 * giữ đầy đủ quyền kiểm duyệt (ghim, khóa, ẩn, xác nhận hay, xóa, xử lý báo cáo vi phạm).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ForumCategory,
  ForumInfo,
  ForumReactionType,
  ForumReplyItem,
  ForumThreadItem,
  masterApi,
  teachingApi,
} from '../../api';
import {
  Badge,
  Btn,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  SearchInput,
  Tone,
  UiSelect,
  errMsg,
  fmtDateTime,
  label,
  useAsync,
  useDebounced,
  useToast,
} from '../../ui';
import { IconPin } from '../../components/Icons';
import { LatexInputControl, MathText } from '../../components/LatexSupport';

interface ReactionMeta {
  type: ForumReactionType;
  label: string;
  emoji: string;
}

const REACTIONS: ReactionMeta[] = [
  { type: 'LIKE', label: 'Thích', emoji: '👍' },
  { type: 'LOVE', label: 'Yêu thích', emoji: '❤️' },
  { type: 'HAHA', label: 'Haha', emoji: '😆' },
  { type: 'WOW', label: 'Ngạc nhiên', emoji: '😮' },
  { type: 'SAD', label: 'Buồn', emoji: '😢' },
  { type: 'ANGRY', label: 'Phẫn nộ', emoji: '😡' },
];

const REACTION_MAP: Record<ForumReactionType, ReactionMeta> = REACTIONS.reduce(
  (acc, item) => ({ ...acc, [item.type]: item }),
  {} as Record<ForumReactionType, ReactionMeta>
);

const CATEGORY_CHIPS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Tất cả' },
  { value: 'QA', label: 'Hỏi đáp' },
  { value: 'DISCUSSION', label: 'Thảo luận' },
  { value: 'ANNOUNCEMENT', label: 'Thông báo' },
  { value: 'EXPERIENCE', label: 'Kinh nghiệm' },
];

const ROLE_LABELS: Record<string, string> = {
  INSTRUCTOR: 'Giảng viên',
  ADMIN: 'Quản trị viên',
  SYSTEM_ADMIN: 'Quản trị viên',
  ACADEMIC_STAFF: 'Giáo vụ',
  HEAD_OF_DEPARTMENT: 'Trưởng bộ môn',
};

function getInitials(name?: string | null): string {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getAvatarTone(name: string, role?: string | null): 'instructor' | 'default' | 'alt' | 'warm' {
  if (role && ['INSTRUCTOR', 'ADMIN', 'SYSTEM_ADMIN', 'HEAD_OF_DEPARTMENT'].includes(role.toUpperCase())) {
    return 'instructor';
  }
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  const pick = hash % 3;
  if (pick === 1) return 'alt';
  if (pick === 2) return 'warm';
  return 'default';
}

function fmtRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return fmtDateTime(iso);
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 45) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return 'Hôm qua';
  if (diffDay < 7) return `${diffDay} ngày trước`;
  return fmtDateTime(iso);
}

function normalizeReactionsMap(
  reactions?: Partial<Record<ForumReactionType, number>>,
  fallbackCount?: number,
  myReaction?: ForumReactionType | null
): Partial<Record<ForumReactionType, number>> {
  const out: Partial<Record<ForumReactionType, number>> = {};
  if (reactions) {
    for (const r of REACTIONS) {
      const c = Number(reactions[r.type] || 0);
      if (c > 0) out[r.type] = c;
    }
  }
  const sum = Object.values(out).reduce((s, n) => s + Number(n || 0), 0);
  if (sum === 0 && (fallbackCount || 0) > 0) {
    out[myReaction || 'LIKE'] = Number(fallbackCount);
  }
  return out;
}

function getTopReactions(reactions: Partial<Record<ForumReactionType, number>>, limit = 3): Array<{ meta: ReactionMeta; count: number }> {
  return REACTIONS
    .map((meta) => ({ meta, count: Number(reactions[meta.type] || 0) }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

function applyOptimisticReaction(
  prevReaction: ForumReactionType | null,
  prevMap: Partial<Record<ForumReactionType, number>>,
  prevCount: number,
  targetReaction: ForumReactionType | 'TOGGLE'
): { myReaction: ForumReactionType | null; reactions: Partial<Record<ForumReactionType, number>>; count: number } {
  const next = { ...normalizeReactionsMap(prevMap, prevCount, prevReaction) };
  let nextReaction: ForumReactionType | null;
  if (targetReaction === 'TOGGLE') {
    nextReaction = prevReaction ? null : 'LIKE';
  } else if (prevReaction === targetReaction) {
    nextReaction = null;
  } else {
    nextReaction = targetReaction;
  }
  if (prevReaction) {
    const dec = Math.max(0, Number(next[prevReaction] || 0) - 1);
    if (dec === 0) delete next[prevReaction];
    else next[prevReaction] = dec;
  }
  if (nextReaction) {
    next[nextReaction] = Number(next[nextReaction] || 0) + 1;
  }
  const count = Object.values(next).reduce((s, n) => s + Number(n || 0), 0);
  return { myReaction: nextReaction, reactions: next, count };
}

function shouldShowSeparateTitle(title: string, body: string): boolean {
  const t = (title || '').trim();
  const b = (body || '').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  if (b === t || b.startsWith(t)) return false;
  return true;
}

function useOutsideClose(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);
  return ref;
}

const ThumbIcon: React.FC<{ filled?: boolean }> = ({ filled }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 10v12" />
    <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
  </svg>
);

const CommentIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

const ShareIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="18" cy="5" r="3" />
    <circle cx="6" cy="12" r="3" />
    <circle cx="18" cy="19" r="3" />
    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
  </svg>
);

const DotsIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </svg>
);

const ImageIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="3" />
    <circle cx="9" cy="9" r="1.7" />
    <path d="m21 15-4.5-4.5L5 21" />
  </svg>
);

const QuestionIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2.2-2.4 3.7" />
    <circle cx="12" cy="17" r="0.6" fill="currentColor" />
  </svg>
);

const FormulaIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 4H9l5 8-5 8h9" />
  </svg>
);

const MegaphoneIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 11v2a2 2 0 0 0 2 2h2l5 4V5L7 9H5a2 2 0 0 0-2 2Z" />
    <path d="M16 8.8a4 4 0 0 1 0 6.4" />
  </svg>
);

const SendIcon: React.FC = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="22" y1="2" x2="11" y2="13" />
    <polygon points="22 2 15 22 11 13 2 9 22 2" />
  </svg>
);

const ReactionPickerPopover: React.FC<{
  selected: ForumReactionType | null;
  compact?: boolean;
  onSelect: (type: ForumReactionType) => void;
}> = ({ selected, compact, onSelect }) => (
  <div
    className={`fb-reaction-picker${compact ? ' fb-reaction-picker--compact' : ''}`}
    role="menu"
    aria-label="Chọn cảm xúc"
  >
    {REACTIONS.map((item) => (
      <button
        key={item.type}
        type="button"
        role="menuitem"
        className={`fb-reaction-option${selected === item.type ? ' is-selected' : ''}`}
        title={item.label}
        aria-label={item.label}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(item.type);
        }}
      >
        {item.emoji}
      </button>
    ))}
  </div>
);

interface ForumWorkspaceProps {
  mode: 'course' | 'class' | 'student_class';
  targetId: string;
  lessonIdFilter?: string;
  compact?: boolean;
}

export const ForumWorkspace: React.FC<ForumWorkspaceProps> = ({ mode, targetId, lessonIdFilter, compact }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });

  const [studentScope, setStudentScope] = useState<'CLASS' | 'COURSE'>('CLASS');
  const [category, setCategory] = useState<string>('');
  const [search, setSearch] = useState('');
  const dSearch = useDebounced(search);

  const [composerPreset, setComposerPreset] = useState<{
    category: ForumCategory;
    focusImage?: boolean;
    focusFormula?: boolean;
  } | null>(null);
  const [reportsOpen, setReportsOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ type: 'THREAD' | 'REPLY'; id: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'THREAD' | 'REPLY'; id: string; onDone: () => void } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [expandedThreads, setExpandedThreads] = useState<Set<string>>(() => new Set());
  const [threadPatches, setThreadPatches] = useState<Record<string, Partial<ForumThreadItem>>>({});

  const meRes = useAsync(() => teachingApi.me(), []);
  const currentUser = meRes.data?.user || null;

  const res = useAsync(async () => {
    const q = { category: category || undefined, search: dSearch || undefined, lesson_id: lessonIdFilter || undefined };
    if (mode === 'course') {
      return {
        active: await masterApi.getCourseForum(targetId, q),
        courseForum: null as null | { forum: ForumInfo; threads: ForumThreadItem[]; can_moderate: boolean },
      };
    }
    if (mode === 'class') return { active: await masterApi.getClassForum(targetId, q), courseForum: null };
    const st = await masterApi.getStudentClassForums(targetId, q);
    return {
      active: { ...st.class_forum, can_post: true },
      courseForum: st.course_forum ? { ...st.course_forum, can_post: true } : null,
    };
  }, [mode, targetId, category, dSearch, lessonIdFilter]);

  useEffect(() => {
    setThreadPatches({});
  }, [res.data]);

  if (res.loading) return <Loading rows={4} />;
  if (res.error) return <ErrorState error={res.error} onRetry={res.reload} />;

  const activeData =
    mode === 'student_class' && studentScope === 'COURSE' && res.data?.courseForum
      ? res.data.courseForum
      : res.data!.active;

  const { forum, can_moderate } = activeData;
  const threads: ForumThreadItem[] = activeData.threads.map((t) =>
    threadPatches[t.id] ? { ...t, ...threadPatches[t.id] } : t
  );

  const patchThread = (threadId: string, patch: Partial<ForumThreadItem>) => {
    setThreadPatches((prev) => ({ ...prev, [threadId]: { ...(prev[threadId] || {}), ...patch } }));
  };

  const toggleExpandThread = (threadId: string) => {
    setExpandedThreads((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) next.delete(threadId);
      else next.add(threadId);
      return next;
    });
  };

  const myName = currentUser?.full_name || 'Bạn';
  const myRole = currentUser?.roles?.[0] || null;

  return (
    <div className={`fb-forum${compact ? ' fb-forum--compact' : ''}`}>
      {/* Header + Scope Switch + Filter Chips */}
      <div className="fb-forum-head">
        <div className="fb-forum-head__top">
          <div style={{ minWidth: 0 }}>
            <h2 className="fb-forum-head__title">{forum.title}</h2>
            {!compact && forum.description && <p className="fb-forum-head__desc">{forum.description}</p>}
          </div>
          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            {mode === 'student_class' && res.data?.courseForum && (
              <>
                <Btn
                  small
                  variant={studentScope === 'CLASS' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setStudentScope('CLASS');
                    setExpandedThreads(new Set());
                  }}
                >
                  Diễn đàn lớp
                </Btn>
                <Btn
                  small
                  variant={studentScope === 'COURSE' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setStudentScope('COURSE');
                    setExpandedThreads(new Set());
                  }}
                >
                  Môn học chung
                </Btn>
              </>
            )}
            {can_moderate && (
              <Btn small variant="secondary" onClick={() => setReportsOpen(true)}>
                Báo cáo vi phạm
              </Btn>
            )}
          </div>
        </div>

        <div className="fb-forum-filters">
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm bài viết, câu hỏi trong diễn đàn…" />
          <div className="fb-chip-row" role="tablist" aria-label="Lọc chuyên mục diễn đàn">
            {CATEGORY_CHIPS.map((chip) => (
              <button
                key={chip.value || 'ALL'}
                type="button"
                role="tab"
                aria-selected={category === chip.value}
                className={`fb-chip${category === chip.value ? ' is-active' : ''}`}
                onClick={() => setCategory(chip.value)}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Facebook-style "Bạn đang nghĩ gì?" Composer */}
      <div className="fb-composer">
        <div className="fb-composer__top">
          <span className="fb-avatar" data-role={getAvatarTone(myName, myRole)} aria-hidden="true">
            {getInitials(myName)}
          </span>
          <button
            type="button"
            className="fb-composer__trigger"
            onClick={() => setComposerPreset({ category: 'DISCUSSION' })}
          >
            {myName === 'Bạn'
              ? 'Bạn đang thắc mắc hay muốn chia sẻ điều gì?'
              : `${myName.split(/\s+/).slice(-1)[0]} ơi, bạn muốn trao đổi điều gì với lớp?`}
          </button>
        </div>
        <div className="fb-composer__actions">
          <button
            type="button"
            className="fb-composer__action"
            data-accent="image"
            onClick={() => setComposerPreset({ category: 'DISCUSSION', focusImage: true })}
          >
            <ImageIcon />
            <span>Ảnh</span>
          </button>
          <button
            type="button"
            className="fb-composer__action"
            data-accent="qa"
            onClick={() => setComposerPreset({ category: 'QA' })}
          >
            <QuestionIcon />
            <span>Hỏi đáp</span>
          </button>
          <button
            type="button"
            className="fb-composer__action"
            data-accent="math"
            onClick={() => setComposerPreset({ category: 'QA', focusFormula: true })}
          >
            <FormulaIcon />
            <span>Công thức</span>
          </button>
          {can_moderate && (
            <button
              type="button"
              className="fb-composer__action"
              data-accent="announce"
              onClick={() => setComposerPreset({ category: 'ANNOUNCEMENT' })}
            >
              <MegaphoneIcon />
              <span>Thông báo</span>
            </button>
          )}
        </div>
      </div>

      {/* Newsfeed Posts */}
      {threads.length === 0 ? (
        <div className="fb-post" style={{ padding: 20 }}>
          <EmptyState
            title="Chưa có bài viết nào"
            text="Hãy là người đầu tiên đăng bài thảo luận, đặt câu hỏi hoặc chia sẻ kinh nghiệm cùng lớp."
            action={
              <Btn variant="primary" onClick={() => setComposerPreset({ category: 'QA' })}>
                Đăng bài đầu tiên
              </Btn>
            }
          />
        </div>
      ) : (
        <div className="fb-feed">
          {threads.map((thread) => (
            <ForumPostCard
              key={thread.id}
              thread={thread}
              currentUserId={currentUser?.id || null}
              currentUserName={myName}
              currentUserRole={myRole}
              canModerate={can_moderate}
              commentsOpen={expandedThreads.has(thread.id)}
              onToggleComments={() => toggleExpandThread(thread.id)}
              onPatchThread={(patch) => patchThread(thread.id, patch)}
              onReloadFeed={res.reload}
              onReport={(type, id) => setReportTarget({ type, id })}
              onRequestDelete={(type, id, onDone) => setDeleteTarget({ type, id, onDone })}
              onOpenImage={(url) => setLightboxUrl(url)}
            />
          ))}
        </div>
      )}

      {composerPreset && (
        <CreatePostModal
          forumId={forum.id}
          authorName={myName}
          authorRole={myRole}
          canModerate={can_moderate}
          lessonId={lessonIdFilter || null}
          initialCategory={composerPreset.category}
          initialShowImage={Boolean(composerPreset.focusImage)}
          initialShowFormula={Boolean(composerPreset.focusFormula)}
          onClose={() => setComposerPreset(null)}
          onCreated={(created) => {
            setComposerPreset(null);
            setExpandedThreads((prev) => new Set(prev).add(created.id));
            push('Đã đăng bài viết', '', 'success');
            res.reload();
          }}
        />
      )}

      {reportTarget && (
        <ReportContentModal
          target={reportTarget}
          onClose={() => setReportTarget(null)}
          onSubmitted={() => {
            setReportTarget(null);
            push('Đã gửi báo cáo cho giảng viên kiểm duyệt', '', 'info');
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDeleteModal
          type={deleteTarget.type}
          onClose={() => setDeleteTarget(null)}
          onConfirm={async () => {
            if (deleteTarget.type === 'THREAD') {
              await masterApi.deleteForumThread(deleteTarget.id);
              push('Đã xóa bài viết', '', 'success');
            } else {
              await masterApi.deleteForumReply(deleteTarget.id);
              push('Đã xóa bình luận', '', 'success');
            }
            const cb = deleteTarget.onDone;
            setDeleteTarget(null);
            cb();
          }}
        />
      )}

      {reportsOpen && (
        <ForumReportsModal
          forumId={forum.id}
          onClose={() => setReportsOpen(false)}
          onResolved={res.reload}
        />
      )}

      {lightboxUrl && (
        <Modal title="Xem ảnh đính kèm" width={820} onClose={() => setLightboxUrl(null)}>
          <img src={lightboxUrl} alt="Ảnh đính kèm bài viết" className="fb-lightbox-img" />
        </Modal>
      )}
    </div>
  );
};

interface ForumPostCardProps {
  thread: ForumThreadItem;
  currentUserId: string | null;
  currentUserName: string;
  currentUserRole: string | null;
  canModerate: boolean;
  commentsOpen: boolean;
  onToggleComments: () => void;
  onPatchThread: (patch: Partial<ForumThreadItem>) => void;
  onReloadFeed: () => void;
  onReport: (type: 'THREAD' | 'REPLY', id: string) => void;
  onRequestDelete: (type: 'THREAD' | 'REPLY', id: string, onDone: () => void) => void;
  onOpenImage: (url: string) => void;
}

const ForumPostCard: React.FC<ForumPostCardProps> = ({
  thread,
  currentUserId,
  currentUserName,
  currentUserRole,
  canModerate,
  commentsOpen,
  onToggleComments,
  onPatchThread,
  onReloadFeed,
  onReport,
  onRequestDelete,
  onOpenImage,
}) => {
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [expandedText, setExpandedText] = useState(false);
  const [replies, setReplies] = useState<ForumReplyItem[] | null>(null);
  const [repliesLoading, setRepliesLoading] = useState(false);
  const [repliesError, setRepliesError] = useState<unknown>(null);
  const [commentBody, setCommentBody] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [showLatex, setShowLatex] = useState(false);
  const [replyingTo, setReplyingTo] = useState<{ id: string; authorName: string } | null>(null);
  const [nestedBody, setNestedBody] = useState('');
  const [nestedBusy, setNestedBusy] = useState(false);

  const hoverTimerRef = useRef<number | null>(null);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useOutsideClose(menuOpen, () => setMenuOpen(false));
  const breakdownRef = useOutsideClose(breakdownOpen, () => setBreakdownOpen(false));

  const fetchReplies = async () => {
    setRepliesLoading(true);
    setRepliesError(null);
    try {
      const data = await masterApi.getForumThread(thread.id);
      setReplies(data.replies || []);
      onPatchThread({
        reply_count: data.thread.reply_count,
        helpful_count: data.thread.helpful_count,
        helpful_by_me: data.thread.helpful_by_me,
        my_reaction: data.thread.my_reaction || (data.thread.helpful_by_me ? 'LIKE' : null),
        reactions: data.thread.reactions || {},
      });
    } catch (e) {
      setRepliesError(e);
    } finally {
      setRepliesLoading(false);
    }
  };

  useEffect(() => {
    if (commentsOpen && replies === null && !repliesLoading) {
      void fetchReplies();
    }
  }, [commentsOpen]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const openPickerDelayed = () => {
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => setPickerOpen(true), 220);
  };

  const closePickerDelayed = () => {
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => setPickerOpen(false), 180);
  };

  const myReaction: ForumReactionType | null =
    thread.my_reaction !== undefined ? thread.my_reaction : thread.helpful_by_me ? 'LIKE' : null;
  const reactionsMap = normalizeReactionsMap(thread.reactions, thread.helpful_count, myReaction);
  const totalReactions = Object.values(reactionsMap).reduce((s, n) => s + Number(n || 0), 0);
  const topReactions = getTopReactions(reactionsMap, 3);
  const activeMeta = myReaction ? REACTION_MAP[myReaction] : null;

  const reactToPost = async (choice: ForumReactionType | 'TOGGLE') => {
    setPickerOpen(false);
    const snapshot = {
      my_reaction: myReaction,
      reactions: reactionsMap,
      helpful_count: thread.helpful_count,
      helpful_by_me: thread.helpful_by_me,
    };
    const next = applyOptimisticReaction(myReaction, reactionsMap, thread.helpful_count, choice);
    onPatchThread({
      my_reaction: next.myReaction,
      reactions: next.reactions,
      helpful_count: next.count,
      helpful_by_me: Boolean(next.myReaction),
    });
    try {
      const apiChoice = choice === 'TOGGLE' ? (myReaction || 'LIKE') : choice;
      const server = await masterApi.toggleForumHelpful('THREAD', thread.id, apiChoice);
      onPatchThread({
        my_reaction: server.my_reaction,
        reactions: server.reactions || {},
        helpful_count: server.helpful_count,
        helpful_by_me: server.helpful_by_me,
      });
    } catch (e) {
      onPatchThread(snapshot);
      toast({ title: 'Không gửi được cảm xúc', detail: errMsg(e), tone: 'error' });
    }
  };

  const reactToReply = async (reply: ForumReplyItem, choice: ForumReactionType | 'TOGGLE') => {
    const prevR: ForumReactionType | null =
      reply.my_reaction !== undefined ? reply.my_reaction : reply.helpful_by_me ? 'LIKE' : null;
    const prevMap = normalizeReactionsMap(reply.reactions, reply.helpful_count, prevR);
    const next = applyOptimisticReaction(prevR, prevMap, reply.helpful_count, choice);
    setReplies((curr) =>
      curr
        ? curr.map((item) =>
            item.id === reply.id
              ? {
                  ...item,
                  my_reaction: next.myReaction,
                  reactions: next.reactions,
                  helpful_count: next.count,
                  helpful_by_me: Boolean(next.myReaction),
                }
              : item
          )
        : curr
    );
    try {
      const apiChoice = choice === 'TOGGLE' ? (prevR || 'LIKE') : choice;
      const server = await masterApi.toggleForumHelpful('REPLY', reply.id, apiChoice);
      setReplies((curr) =>
        curr
          ? curr.map((item) =>
              item.id === reply.id
                ? {
                    ...item,
                    my_reaction: server.my_reaction,
                    reactions: server.reactions || {},
                    helpful_count: server.helpful_count,
                    helpful_by_me: server.helpful_by_me,
                  }
                : item
            )
          : curr
      );
    } catch (e) {
      setReplies((curr) => (curr ? curr.map((item) => (item.id === reply.id ? reply : item)) : curr));
      toast({ title: 'Không gửi được cảm xúc', detail: errMsg(e), tone: 'error' });
    }
  };

  const submitComment = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const content = commentBody.trim();
    if (!content) return;
    setCommentBusy(true);
    try {
      const created = await masterApi.createForumReply(thread.id, content);
      setCommentBody('');
      setReplies((curr) => [...(curr || []), created]);
      onPatchThread({ reply_count: Number(thread.reply_count || 0) + 1 });
    } catch (err) {
      toast({ title: 'Không gửi được bình luận', detail: errMsg(err), tone: 'error' });
    } finally {
      setCommentBusy(false);
    }
  };

  const submitNestedReply = async (e: React.FormEvent, parentId: string) => {
    e.preventDefault();
    const content = nestedBody.trim();
    if (!content) return;
    setNestedBusy(true);
    try {
      const created = await masterApi.createForumReply(thread.id, content, parentId);
      setNestedBody('');
      setReplyingTo(null);
      setReplies((curr) => [...(curr || []), created]);
      onPatchThread({ reply_count: Number(thread.reply_count || 0) + 1 });
    } catch (err) {
      toast({ title: 'Không gửi được phản hồi', detail: errMsg(err), tone: 'error' });
    } finally {
      setNestedBusy(false);
    }
  };

  const handleShare = async () => {
    const shareText = `${thread.title ? `${thread.title} — ` : ''}${window.location.href}`;
    try {
      await navigator.clipboard.writeText(shareText);
      toast({ title: 'Đã sao chép liên kết bài viết', tone: 'success' });
    } catch {
      toast({ title: 'Không sao chép được liên kết', tone: 'info' });
    }
  };

  const handleOpenCommentAndFocus = () => {
    if (!commentsOpen) onToggleComments();
    window.setTimeout(() => commentInputRef.current?.focus(), 60);
  };

  const isOwner = Boolean(currentUserId && thread.author_id === currentUserId);
  const roleTag = thread.author_role ? ROLE_LABELS[thread.author_role.toUpperCase()] : null;
  const showTitle = shouldShowSeparateTitle(thread.title, thread.body);
  const isLongBody = thread.body.length > 520;
  const displayBody = isLongBody && !expandedText ? `${thread.body.slice(0, 520)}…` : thread.body;

  // Group replies into top-level and nested children (max 2 levels like Facebook)
  const { rootReplies, childMap } = useMemo(() => {
    const list = replies || [];
    const byId = new Set(list.map((r) => r.id));
    const roots: ForumReplyItem[] = [];
    const children: Record<string, ForumReplyItem[]> = {};
    for (const r of list) {
      if (r.parent_reply_id && byId.has(r.parent_reply_id)) {
        if (!children[r.parent_reply_id]) children[r.parent_reply_id] = [];
        children[r.parent_reply_id].push(r);
      } else {
        roots.push(r);
      }
    }
    return { rootReplies: roots, childMap: children };
  }, [replies]);

  return (
    <article className={`fb-post${thread.is_hidden ? ' is-hidden' : ''}`}>
      {/* Header */}
      <div className="fb-post__header">
        <div className="fb-post__author-row">
          <span
            className="fb-avatar"
            data-role={getAvatarTone(thread.author_name, thread.author_role)}
            aria-hidden="true"
          >
            {getInitials(thread.author_name)}
          </span>
          <div className="fb-post__meta-col">
            <div className="fb-post__name-line">
              <span className="fb-post__author">{thread.author_name}</span>
              {roleTag && <span className="fb-post__role-tag">{roleTag}</span>}
              <Badge kind="forumCategory" value={thread.category} />
            </div>
            <div className="fb-post__sub-line">
              <span title={fmtDateTime(thread.created_at)}>{fmtRelativeTime(thread.created_at)}</span>
              {thread.is_pinned && (
                <span className="fb-post__pin">
                  <IconPin size={12} /> Đã ghim
                </span>
              )}
              {thread.is_locked && <Tone tone="muted">Đã khóa</Tone>}
              {thread.is_hidden && <Tone tone="danger">Đang ẩn</Tone>}
            </div>
          </div>
        </div>

        <div className="fb-post__menu-wrap" ref={menuRef}>
          <button
            type="button"
            className="fb-icon-btn"
            aria-label="Tùy chọn bài viết"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <DotsIcon />
          </button>
          {menuOpen && (
            <div className="fb-menu" role="menu">
              {canModerate && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="fb-menu__item"
                    onClick={async () => {
                      setMenuOpen(false);
                      await masterApi.moderateForumThread(thread.id, { is_pinned: !thread.is_pinned });
                      onReloadFeed();
                    }}
                  >
                    {thread.is_pinned ? 'Bỏ ghim bài viết' : 'Ghim lên đầu diễn đàn'}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="fb-menu__item"
                    onClick={async () => {
                      setMenuOpen(false);
                      await masterApi.moderateForumThread(thread.id, { is_locked: !thread.is_locked });
                      onReloadFeed();
                    }}
                  >
                    {thread.is_locked ? 'Mở khóa bình luận' : 'Khóa bình luận'}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="fb-menu__item"
                    onClick={async () => {
                      setMenuOpen(false);
                      await masterApi.moderateForumThread(thread.id, { is_hidden: !thread.is_hidden });
                      onReloadFeed();
                    }}
                  >
                    {thread.is_hidden ? 'Hiện lại bài viết' : 'Ẩn bài viết'}
                  </button>
                  <div className="fb-menu__divider" />
                </>
              )}
              <button
                type="button"
                role="menuitem"
                className="fb-menu__item"
                onClick={() => {
                  setMenuOpen(false);
                  onReport('THREAD', thread.id);
                }}
              >
                Báo cáo vi phạm
              </button>
              {(isOwner || canModerate) && (
                <button
                  type="button"
                  role="menuitem"
                  className="fb-menu__item fb-menu__item--danger"
                  onClick={() => {
                    setMenuOpen(false);
                    onRequestDelete('THREAD', thread.id, onReloadFeed);
                  }}
                >
                  Xóa bài viết
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="fb-post__content">
        {showTitle && <h3 className="fb-post__title">{thread.title}</h3>}
        <p className="fb-post__text">
          <MathText text={displayBody} />
        </p>
        {isLongBody && (
          <button
            type="button"
            className="fb-post__more-btn"
            onClick={() => setExpandedText((v) => !v)}
          >
            {expandedText ? 'Thu gọn' : 'Xem thêm'}
          </button>
        )}
        {thread.lesson_title && (
          <span className="fb-post__lesson-tag">Bài học: {thread.lesson_title}</span>
        )}
      </div>

      {thread.image_url && (
        <button
          type="button"
          className="fb-post__media-btn"
          onClick={() => onOpenImage(thread.image_url!)}
          aria-label="Phóng to ảnh đính kèm"
        >
          <img src={thread.image_url} alt={thread.title || 'Ảnh bài viết'} className="fb-post__image" loading="lazy" />
        </button>
      )}

      {/* Reaction & Comment Counts Row */}
      {(totalReactions > 0 || thread.reply_count > 0) && (
        <div className="fb-post__stats">
          <div ref={breakdownRef} style={{ position: 'relative' }}>
            {totalReactions > 0 && (
              <button
                type="button"
                className="fb-react-summary tabular-nums"
                onClick={() => setBreakdownOpen((v) => !v)}
                aria-label={`${totalReactions} lượt cảm xúc`}
              >
                <span className="fb-react-stack" aria-hidden="true">
                  {topReactions.map(({ meta }) => (
                    <span key={meta.type} className="fb-react-dot">
                      {meta.emoji}
                    </span>
                  ))}
                </span>
                <span className="fb-react-summary__count">{totalReactions}</span>
              </button>
            )}
            {breakdownOpen && (
              <div className="fb-react-breakdown" role="status">
                {getTopReactions(reactionsMap, 6).map(({ meta, count }) => (
                  <div key={meta.type} className="fb-react-breakdown__row">
                    <span>
                      {meta.emoji} {meta.label}
                    </span>
                    <strong className="tabular-nums">{count}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="fb-post__stats-right">
            {thread.reply_count > 0 && (
              <button type="button" className="fb-stats-link tabular-nums" onClick={onToggleComments}>
                {thread.reply_count} bình luận
              </button>
            )}
          </div>
        </div>
      )}

      {/* 3-Button Facebook Action Bar */}
      <div className="fb-post__actions">
        <div
          className="fb-action-slot"
          onMouseEnter={openPickerDelayed}
          onMouseLeave={closePickerDelayed}
        >
          {pickerOpen && (
            <ReactionPickerPopover
              selected={myReaction}
              onSelect={(type) => void reactToPost(type)}
            />
          )}
          <button
            type="button"
            className="fb-action-btn"
            data-reaction={myReaction || undefined}
            aria-pressed={Boolean(myReaction)}
            onClick={() => void reactToPost('TOGGLE')}
            onContextMenu={(e) => {
              e.preventDefault();
              setPickerOpen((v) => !v);
            }}
          >
            {activeMeta ? (
              <>
                <span aria-hidden="true" style={{ fontSize: 16, lineHeight: 1 }}>{activeMeta.emoji}</span>
                <span>{activeMeta.label}</span>
              </>
            ) : (
              <>
                <ThumbIcon />
                <span>Thích</span>
              </>
            )}
          </button>
        </div>

        <button type="button" className="fb-action-btn" onClick={handleOpenCommentAndFocus}>
          <CommentIcon />
          <span>Bình luận</span>
        </button>

        <button type="button" className="fb-action-btn" onClick={() => void handleShare()}>
          <ShareIcon />
          <span>Chia sẻ</span>
        </button>
      </div>

      {/* Inline Comments Section */}
      {commentsOpen && (
        <div className="fb-comments">
          {repliesLoading && <Loading rows={2} />}
          {!repliesLoading && Boolean(repliesError) && (
            <ErrorState error={repliesError} onRetry={() => void fetchReplies()} />
          )}

          {!repliesLoading && !repliesError && (
            <>
              {rootReplies.length > 0 && <div className="fb-comments__sort">Tất cả bình luận ({replies?.length || 0})</div>}

              <div className="fb-comment-list">
                {rootReplies.map((reply) => {
                  const nested = childMap[reply.id] || [];
                  return (
                    <div key={reply.id} className="fb-comment-thread">
                      <CommentBubbleItem
                        reply={reply}
                        currentUserId={currentUserId}
                        canModerate={canModerate}
                        isLocked={thread.is_locked}
                        onReact={(choice) => void reactToReply(reply, choice)}
                        onReplyClick={() => {
                          setReplyingTo({ id: reply.id, authorName: reply.author_name });
                          setNestedBody('');
                        }}
                        onModerate={async (patch) => {
                          await masterApi.moderateForumReply(reply.id, patch);
                          await fetchReplies();
                        }}
                        onReport={() => onReport('REPLY', reply.id)}
                        onDelete={() =>
                          onRequestDelete('REPLY', reply.id, () => {
                            void fetchReplies();
                          })
                        }
                      />

                      {(nested.length > 0 || replyingTo?.id === reply.id) && (
                        <div className="fb-comment-children">
                          {nested.map((child) => (
                            <CommentBubbleItem
                              key={child.id}
                              reply={child}
                              nested
                              currentUserId={currentUserId}
                              canModerate={canModerate}
                              isLocked={thread.is_locked}
                              onReact={(choice) => void reactToReply(child, choice)}
                              onReplyClick={() => {
                                setReplyingTo({ id: reply.id, authorName: child.author_name });
                                setNestedBody(`@${child.author_name} `);
                              }}
                              onModerate={async (patch) => {
                                await masterApi.moderateForumReply(child.id, patch);
                                await fetchReplies();
                              }}
                              onReport={() => onReport('REPLY', child.id)}
                              onDelete={() =>
                                onRequestDelete('REPLY', child.id, () => {
                                  void fetchReplies();
                                })
                              }
                            />
                          ))}

                          {replyingTo?.id === reply.id && (!thread.is_locked || canModerate) && (
                            <form
                              className="fb-comment-form"
                              onSubmit={(e) => void submitNestedReply(e, reply.id)}
                            >
                              <span
                                className="fb-avatar fb-avatar--xs"
                                data-role={getAvatarTone(currentUserName, currentUserRole)}
                                aria-hidden="true"
                              >
                                {getInitials(currentUserName)}
                              </span>
                              <div className="fb-comment-form__box">
                                <div className="fb-comment-form__row">
                                  <textarea
                                    rows={1}
                                    className="fb-comment-form__input"
                                    value={nestedBody}
                                    onChange={(e) => setNestedBody(e.target.value)}
                                    placeholder={`Trả lời ${replyingTo.authorName}…`}
                                    autoFocus
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        void submitNestedReply(e as unknown as React.FormEvent, reply.id);
                                      } else if (e.key === 'Escape') {
                                        setReplyingTo(null);
                                      }
                                    }}
                                  />
                                  <button
                                    type="submit"
                                    className="fb-comment-send"
                                    disabled={nestedBusy || !nestedBody.trim()}
                                    aria-label="Gửi phản hồi"
                                  >
                                    <SendIcon />
                                  </button>
                                </div>
                              </div>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {thread.is_locked && !canModerate ? (
                <p className="t-small" style={{ color: 'var(--text-muted)', margin: '4px 4px 0' }}>
                  Giảng viên đã khóa bình luận cho bài viết này.
                </p>
              ) : (
                <form className="fb-comment-form" onSubmit={(e) => void submitComment(e)}>
                  <span
                    className="fb-avatar fb-avatar--sm"
                    data-role={getAvatarTone(currentUserName, currentUserRole)}
                    aria-hidden="true"
                  >
                    {getInitials(currentUserName)}
                  </span>
                  <div className="fb-comment-form__box">
                    {showLatex ? (
                      <LatexInputControl
                        as="textarea"
                        rows={2}
                        value={commentBody}
                        onChange={setCommentBody}
                        placeholder="Viết bình luận (hỗ trợ $...$ cho công thức LaTeX)…"
                      />
                    ) : (
                      <div className="fb-comment-form__row">
                        <textarea
                          ref={commentInputRef}
                          rows={1}
                          className="fb-comment-form__input"
                          value={commentBody}
                          onChange={(e) => setCommentBody(e.target.value)}
                          placeholder="Viết bình luận công khai…"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              void submitComment();
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="fb-icon-btn fb-icon-btn--sm"
                          title="Chèn công thức LaTeX"
                          aria-label="Chèn công thức LaTeX"
                          onClick={() => setShowLatex(true)}
                        >
                          <FormulaIcon />
                        </button>
                        <button
                          type="submit"
                          className="fb-comment-send"
                          disabled={commentBusy || !commentBody.trim()}
                          aria-label="Gửi bình luận"
                        >
                          <SendIcon />
                        </button>
                      </div>
                    )}
                    {showLatex && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <button type="button" className="fb-comment__act-btn" onClick={() => setShowLatex(false)}>
                          Thu gọn khung công thức
                        </button>
                        <Btn small variant="primary" type="submit" loading={commentBusy} disabled={!commentBody.trim()}>
                          Gửi bình luận
                        </Btn>
                      </div>
                    )}
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
};

const CommentBubbleItem: React.FC<{
  reply: ForumReplyItem;
  nested?: boolean;
  currentUserId: string | null;
  canModerate: boolean;
  isLocked: boolean;
  onReact: (choice: ForumReactionType | 'TOGGLE') => void;
  onReplyClick: () => void;
  onModerate: (patch: { is_endorsed?: boolean; is_hidden?: boolean }) => Promise<void>;
  onReport: () => void;
  onDelete: () => void;
}> = ({
  reply,
  nested,
  currentUserId,
  canModerate,
  isLocked,
  onReact,
  onReplyClick,
  onModerate,
  onReport,
  onDelete,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const hoverTimerRef = useRef<number | null>(null);
  const menuRef = useOutsideClose(menuOpen, () => setMenuOpen(false));

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const myReaction: ForumReactionType | null =
    reply.my_reaction !== undefined ? reply.my_reaction : reply.helpful_by_me ? 'LIKE' : null;
  const reactionsMap = normalizeReactionsMap(reply.reactions, reply.helpful_count, myReaction);
  const totalReactions = Object.values(reactionsMap).reduce((s, n) => s + Number(n || 0), 0);
  const topReactions = getTopReactions(reactionsMap, 3);
  const activeMeta = myReaction ? REACTION_MAP[myReaction] : null;
  const isOwner = Boolean(currentUserId && reply.author_id === currentUserId);

  return (
    <div className={`fb-comment${reply.is_hidden ? ' is-hidden' : ''}`}>
      <span
        className={`fb-avatar${nested ? ' fb-avatar--xs' : ' fb-avatar--sm'}`}
        data-role={getAvatarTone(reply.author_name, reply.author_role)}
        aria-hidden="true"
      >
        {getInitials(reply.author_name)}
      </span>
      <div className="fb-comment__main">
        <div className="fb-comment__bubble-row">
          <div className={`fb-comment__bubble${reply.is_endorsed ? ' is-endorsed' : ''}`}>
            <div className="fb-comment__author-line">
              <span className="fb-comment__author">{reply.author_name}</span>
              {reply.is_endorsed && <span className="fb-comment__endorsed-tag">✓ Giảng viên xác nhận chuẩn</span>}
              {reply.is_hidden && <Tone tone="danger">Đang ẩn</Tone>}
            </div>
            <div className="fb-comment__body">
              <MathText text={reply.body} />
            </div>
            {totalReactions > 0 && (
              <span className="fb-comment__reaction-pill tabular-nums" aria-label={`${totalReactions} cảm xúc`}>
                {topReactions.map(({ meta }) => (
                  <span key={meta.type} aria-hidden="true">{meta.emoji}</span>
                ))}
                {totalReactions > 1 && <span>{totalReactions}</span>}
              </span>
            )}
          </div>

          <div className="fb-post__menu-wrap" ref={menuRef}>
            <button
              type="button"
              className="fb-icon-btn fb-icon-btn--sm"
              aria-label="Tùy chọn bình luận"
              onClick={() => setMenuOpen((v) => !v)}
            >
              <DotsIcon />
            </button>
            {menuOpen && (
              <div className="fb-menu" role="menu">
                {canModerate && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="fb-menu__item"
                      onClick={() => {
                        setMenuOpen(false);
                        void onModerate({ is_endorsed: !reply.is_endorsed });
                      }}
                    >
                      {reply.is_endorsed ? 'Bỏ xác nhận câu trả lời hay' : 'Xác nhận câu trả lời hay'}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="fb-menu__item"
                      onClick={() => {
                        setMenuOpen(false);
                        void onModerate({ is_hidden: !reply.is_hidden });
                      }}
                    >
                      {reply.is_hidden ? 'Hiện lại bình luận' : 'Ẩn bình luận'}
                    </button>
                    <div className="fb-menu__divider" />
                  </>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="fb-menu__item"
                  onClick={() => {
                    setMenuOpen(false);
                    onReport();
                  }}
                >
                  Báo cáo bình luận
                </button>
                {(isOwner || canModerate) && (
                  <button
                    type="button"
                    role="menuitem"
                    className="fb-menu__item fb-menu__item--danger"
                    onClick={() => {
                      setMenuOpen(false);
                      onDelete();
                    }}
                  >
                    Xóa bình luận
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className={`fb-comment__actions${totalReactions > 0 ? ' has-pill' : ''}`}>
          <div
            style={{ position: 'relative', display: 'inline-flex' }}
            onMouseEnter={() => {
              if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
              hoverTimerRef.current = window.setTimeout(() => setPickerOpen(true), 220);
            }}
            onMouseLeave={() => {
              if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
              hoverTimerRef.current = window.setTimeout(() => setPickerOpen(false), 180);
            }}
          >
            {pickerOpen && (
              <ReactionPickerPopover
                compact
                selected={myReaction}
                onSelect={(type) => {
                  setPickerOpen(false);
                  onReact(type);
                }}
              />
            )}
            <button
              type="button"
              className="fb-comment__act-btn"
              data-reaction={myReaction || undefined}
              onClick={() => onReact('TOGGLE')}
            >
              {activeMeta ? `${activeMeta.emoji} ${activeMeta.label}` : 'Thích'}
            </button>
          </div>
          {(!isLocked || canModerate) && (
            <button type="button" className="fb-comment__act-btn" onClick={onReplyClick}>
              Phản hồi
            </button>
          )}
          <span title={fmtDateTime(reply.created_at)}>{fmtRelativeTime(reply.created_at)}</span>
        </div>
      </div>
    </div>
  );
};

const CreatePostModal: React.FC<{
  forumId: string;
  authorName: string;
  authorRole: string | null;
  canModerate: boolean;
  lessonId: string | null;
  initialCategory: ForumCategory;
  initialShowImage: boolean;
  initialShowFormula: boolean;
  onClose: () => void;
  onCreated: (t: ForumThreadItem) => void;
}> = ({
  forumId,
  authorName,
  authorRole,
  canModerate,
  lessonId,
  initialCategory,
  initialShowImage,
  initialShowFormula,
  onClose,
  onCreated,
}) => {
  const [category, setCategory] = useState<ForumCategory>(initialCategory);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [showImageField, setShowImageField] = useState(initialShowImage);
  const [showTitleField, setShowTitleField] = useState(false);
  const [showFormula, setShowFormula] = useState(initialShowFormula);
  const [isPinned, setIsPinned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const trimmedImg = imageUrl.trim();
  const imgPreviewValid = /^https?:\/\//i.test(trimmedImg);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) {
      setErr('Vui lòng nhập nội dung bài viết.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const created = await masterApi.createForumThread(forumId, {
        category,
        title: title.trim() || undefined,
        body: body.trim(),
        image_url: trimmedImg || undefined,
        lesson_id: lessonId,
        is_pinned: canModerate ? isPinned : false,
      });
      onCreated(created);
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo bài viết"
      width={560}
      onClose={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', width: '100%', gap: 8 }}>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn
            variant="primary"
            type="submit"
            form="fb-create-post-form"
            loading={busy}
            disabled={!body.trim()}
          >
            Đăng bài
          </Btn>
        </div>
      }
    >
      <form id="fb-create-post-form" className="t-stack" style={{ gap: 12 }} onSubmit={(e) => void submit(e)}>
        <div className="fb-modal-author">
          <span className="fb-avatar" data-role={getAvatarTone(authorName, authorRole)} aria-hidden="true">
            {getInitials(authorName)}
          </span>
          <div className="fb-modal-author__info">
            <span className="fb-modal-author__name">{authorName}</span>
            <div className="fb-modal-author__controls">
              <UiSelect
                className="t-input"
                aria-label="Chọn chuyên mục bài viết"
                value={category}
                onChange={(e) => setCategory(e.target.value as ForumCategory)}
                style={{ minHeight: 30, padding: '2px 26px 2px 10px', fontSize: 12.5 }}
              >
                <option value="QA">Hỏi đáp bài học</option>
                <option value="DISCUSSION">Thảo luận chung</option>
                <option value="EXPERIENCE">Chia sẻ kinh nghiệm</option>
                {canModerate && <option value="ANNOUNCEMENT">Thông báo giảng viên</option>}
              </UiSelect>
              {canModerate && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <input type="checkbox" checked={isPinned} onChange={(e) => setIsPinned(e.target.checked)} />
                  Ghim lên đầu
                </label>
              )}
            </div>
          </div>
        </div>

        {showTitleField && (
          <input
            className="t-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Tiêu đề bài viết (tùy chọn)…"
            maxLength={200}
          />
        )}

        {showFormula ? (
          <LatexInputControl
            as="textarea"
            rows={5}
            value={body}
            onChange={setBody}
            placeholder="Chia sẻ câu hỏi, kiến thức hoặc công thức ($...$ cho LaTeX)…"
            required
          />
        ) : (
          <textarea
            className="t-input"
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={`${authorName.split(/\s+/).slice(-1)[0]} ơi, bạn muốn chia sẻ điều gì?`}
            autoFocus
            required
            style={{ fontSize: 15, lineHeight: 1.5, resize: 'vertical' }}
          />
        )}

        {showImageField && (
          <div className="t-stack" style={{ gap: 8 }}>
            <input
              className="t-input"
              type="url"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="Dán liên kết hình ảnh (https://…)"
            />
            {imgPreviewValid && (
              <div className="fb-modal-img-preview">
                <img src={trimmedImg} alt="Xem trước ảnh đính kèm" />
                <button
                  type="button"
                  className="fb-modal-img-remove"
                  aria-label="Xóa ảnh đính kèm"
                  onClick={() => setImageUrl('')}
                >
                  ×
                </button>
              </div>
            )}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            padding: '8px 12px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>Thêm vào bài viết</span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className="fb-composer__action"
              data-accent="image"
              onClick={() => setShowImageField((v) => !v)}
            >
              <ImageIcon />
              <span>Ảnh</span>
            </button>
            <button
              type="button"
              className="fb-composer__action"
              data-accent="math"
              onClick={() => setShowFormula((v) => !v)}
            >
              <FormulaIcon />
              <span>LaTeX</span>
            </button>
            <button
              type="button"
              className="fb-composer__action"
              data-accent="qa"
              onClick={() => setShowTitleField((v) => !v)}
            >
              <span>Tiêu đề</span>
            </button>
          </div>
        </div>

        {err && (
          <p className="t-field__error" role="alert" style={{ margin: 0 }}>
            {err}
          </p>
        )}
      </form>
    </Modal>
  );
};

const ConfirmDeleteModal: React.FC<{
  type: 'THREAD' | 'REPLY';
  onClose: () => void;
  onConfirm: () => Promise<void>;
}> = ({ type, onClose, onConfirm }) => {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const labelText = type === 'THREAD' ? 'bài viết' : 'bình luận';

  return (
    <Modal
      title={`Xóa ${labelText}?`}
      width={420}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn
            variant="danger"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await onConfirm();
              } catch (e) {
                setErr(errMsg(e));
                setBusy(false);
              }
            }}
          >
            Xóa {labelText}
          </Btn>
        </>
      }
    >
      <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
        {type === 'THREAD'
          ? 'Bài viết cùng toàn bộ bình luận và cảm xúc bên trong sẽ bị xóa vĩnh viễn.'
          : 'Bình luận này cùng các phản hồi con liên quan sẽ bị xóa vĩnh viễn.'}
      </p>
      {err && <p className="t-field__error" role="alert">{err}</p>}
    </Modal>
  );
};

const ReportContentModal: React.FC<{
  target: { type: 'THREAD' | 'REPLY'; id: string };
  onClose: () => void;
  onSubmitted: () => void;
}> = ({ target, onClose, onSubmitted }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await masterApi.createForumReport({ target_type: target.type, target_id: target.id, reason: reason.trim() });
      onSubmitted();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Báo cáo nội dung vi phạm"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="danger" type="submit" form="forum-report-form" loading={busy}>
            Gửi báo cáo
          </Btn>
        </>
      }
    >
      <form id="forum-report-form" onSubmit={(e) => void submit(e)}>
        <Field label="Lý do báo cáo" required wide>
          <textarea
            className="t-input"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Mô tả ngắn gọn nội dung vi phạm quy định lớp học…"
            required
          />
        </Field>
        {err && <p className="t-field__error" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};

const ForumReportsModal: React.FC<{ forumId: string; onClose: () => void; onResolved: () => void }> = ({
  forumId,
  onClose,
  onResolved,
}) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });
  const reports = useAsync(() => masterApi.listForumReports(forumId), [forumId]);

  return (
    <Modal title="Danh sách báo cáo vi phạm" onClose={onClose} width={680}>
      {reports.loading && <Loading rows={3} />}
      {reports.error && <ErrorState error={reports.error} />}
      {reports.data && reports.data.items.length === 0 && (
        <EmptyState title="Không có báo cáo nào đang chờ xử lý" />
      )}
      {reports.data && reports.data.items.length > 0 && (
        <div className="t-list">
          {reports.data.items.map((rep) => (
            <div key={rep.id} className="t-list-item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong>{rep.reporter_name}</strong>
                <Tone tone={rep.status === 'PENDING' || rep.status === 'OPEN' ? 'warning' : 'success'}>
                  {label('reportStatus', rep.status)}
                </Tone>
              </div>
              <p style={{ margin: '6px 0' }}>{rep.reason}</p>
              {(rep.status === 'PENDING' || rep.status === 'OPEN') && (
                <div className="t-actions">
                  <Btn
                    small
                    onClick={async () => {
                      await masterApi.resolveForumReport(rep.id, { action: 'DISMISS', resolution_note: 'Không vi phạm quy định' });
                      push('Đã bỏ qua báo cáo', '', 'info');
                      reports.reload();
                      onResolved();
                    }}
                  >
                    Bỏ qua
                  </Btn>
                  <Btn
                    small
                    variant="danger"
                    onClick={async () => {
                      await masterApi.resolveForumReport(rep.id, { action: 'HIDE_CONTENT', resolution_note: 'Ẩn nội dung vi phạm' });
                      push('Đã ẩn nội dung bị báo cáo', '', 'success');
                      reports.reload();
                      onResolved();
                    }}
                  >
                    Ẩn nội dung vi phạm
                  </Btn>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
};
