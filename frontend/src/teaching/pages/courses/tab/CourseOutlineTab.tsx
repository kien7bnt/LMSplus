import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CourseDetail,
  OutlineChapter,
  OutlineLesson,
  Resource,
  WikiPageItem,
  masterApi,
  saveBlob,
  teachingApi,
} from '../../../api';
import { BlockList } from '../../../BlockRenderer';
import { WikiAnnotatedText, WikiReaderProvider } from '../../../WikiText';
import { IconGripVertical, IconMonitor, IconSmartphone } from '../../../studio/StudioIcons';
import {
  Badge,
  Btn,
  Card,
  ConfirmDialog,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  SearchInput,
  Tone,
  errMsg,
  normalizeViText,
  useAsync,
  useToast,
} from '../../../ui';
import {
  IconArchiveBox,
  IconChevronDown,
  IconChevronRight,
  IconEdit,
  IconEye,
  IconFile,
  IconFolderTree,
  IconLayers,
  IconPlus,
  IconRestore,
  IconSortOrder,
  IconTrash,
} from '../../../components/Icons';

const normalizeSubmittedTitle = (raw: string) => raw.replace(/\s*:\s*$/, '').trim();

const COMPACT_INPUT_STYLE: React.CSSProperties = {
  minHeight: 36,
  padding: '6px 12px',
  fontSize: 14,
};

const ChapterSymbol: React.FC = () => (
  <span className="trn-symbol trn-symbol--sm trn-symbol--primary" aria-hidden="true">
    <IconLayers size={14} />
  </span>
);

type DragItem =
  | { type: 'topic'; id: string }
  | { type: 'chapter'; id: string; fromTopicId: string | null }
  | { type: 'lesson'; id: string; fromChapterId: string };

type DropTarget = {
  type: 'topic' | 'chapter' | 'lesson';
  id: string;
  position: 'before' | 'after' | 'inside';
};

type SelectedNode =
  | { type: 'topic'; id: string }
  | { type: 'chapter'; id: string }
  | { type: 'lesson'; id: string };

type FlatNavNode = {
  key: string;
  type: 'topic' | 'chapter' | 'lesson';
  id: string;
};

type EditModalTarget =
  | { type: 'topic'; id: string; title: string; description: string }
  | { type: 'chapter'; id: string; title: string; description: string; topicTitle?: string }
  | { type: 'lesson'; id: string; title: string; description: string; chapterTitle?: string };

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

const LessonPreviewModal: React.FC<{
  lesson: OutlineLesson;
  chapterTitle: string;
  resources: Resource[];
  wikiPages: WikiPageItem[];
  canEditDraft: boolean;
  onClose: () => void;
}> = ({ lesson: summary, chapterTitle, resources, wikiPages, canEditDraft, onClose }) => {
  const [viewport, setViewport] = useState<'DESKTOP' | 'MOBILE'>('DESKTOP');
  const req = useAsync(() => teachingApi.lesson(summary.id), [summary.id]);

  const resourceMap = useMemo(() => {
    const m: Record<string, Resource & { available: boolean }> = {};
    resources.forEach((r) => {
      m[r.id] = { ...r, available: r.available !== false };
    });
    return m;
  }, [resources]);

  const lesson = req.data && req.data.id === summary.id ? req.data : null;

  return (
    <Modal
      title={summary.title}
      titleBadge={
        summary.publish_status === 'ARCHIVED' ? (
          <Badge kind="lesson" value="ARCHIVED" />
        ) : summary.has_unpublished_changes ? (
          <Tone tone="warning">Bản nháp</Tone>
        ) : (
          <Badge kind="lesson" value="PUBLISHED" />
        )
      }
      width={920}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>Đóng</Btn>
          {canEditDraft && (
            <Link className="t-btn t-btn--primary" to={`/teaching/lessons/${summary.id}`}>
              Mở Lesson Studio
            </Link>
          )}
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <span className="t-muted t-small" style={{ fontSize: 12 }}>
            {chapterTitle} · Phiên bản <strong className="tabular-nums">v{summary.published_version || 0}</strong>
            {summary.duration_minutes > 0 && (
              <>
                {' · '}
                <span className="tabular-nums">{summary.duration_minutes} phút</span>
              </>
            )}
          </span>

          <div className="t-seg" role="group" aria-label="Khung màn hình thiết bị">
            <button
              type="button"
              aria-pressed={viewport === 'DESKTOP'}
              onClick={() => setViewport('DESKTOP')}
            >
              <IconMonitor size={14} /> Máy tính
            </button>
            <button
              type="button"
              aria-pressed={viewport === 'MOBILE'}
              onClick={() => setViewport('MOBILE')}
            >
              <IconSmartphone size={14} /> Điện thoại
            </button>
          </div>
        </div>

        {req.loading || (!req.error && !lesson) ? (
          <Loading rows={4} />
        ) : req.error || !lesson ? (
          <ErrorState error={req.error} onRetry={req.reload} />
        ) : (
          <div className={`ls-preview-stage ${viewport === 'MOBILE' ? 'is-mobile' : ''}`}>
            <WikiReaderProvider wikiPages={wikiPages}>
              {lesson.objectives && (
                <div className="t-callout" style={{ marginBottom: 16 }}>
                  <strong>Mục tiêu bài học</strong>
                  <span style={{ whiteSpace: 'pre-wrap' }}>
                    <WikiAnnotatedText text={lesson.objectives} wikiPages={wikiPages} />
                  </span>
                </div>
              )}

              {lesson.blocks.length === 0 ? (
                <EmptyState
                  title="Chưa có nội dung bài giảng"
                  text="Hãy mở Lesson Studio để thêm văn bản, video, tài liệu hoặc câu hỏi tương tác cho bài học này."
                  action={
                    canEditDraft ? (
                      <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/lessons/${lesson.id}`}>
                        Soạn nội dung
                      </Link>
                    ) : undefined
                  }
                />
              ) : (
                <BlockList
                  blocks={lesson.blocks}
                  ctx={{
                    previewMode: true,
                    viewerRole: 'INSTRUCTOR',
                    resources: resourceMap,
                    wikiPages,
                    videoMarkers: lesson.video_markers || [],
                    onDownload: async (resId) => {
                      const f = await teachingApi.downloadResource(resId);
                      saveBlob(f);
                    },
                  }}
                />
              )}
            </WikiReaderProvider>
          </div>
        )}
      </div>
    </Modal>
  );
};

export const CourseOutlineTab: React.FC<{
  course: CourseDetail;
  onChanged: () => void;
  setOutline: (o: OutlineChapter[]) => void;
}> = ({ course, onChanged, setOutline }) => {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const isContentLocked = ['PENDING_APPROVAL', 'DEPRECATED'].includes(course.lifecycle_status || '');
  const canManage = course.capabilities.can_manage && !isContentLocked;
  const canEditLessonTitle = canManage || course.capabilities.can_edit_draft;
  const collapseStorageKey = `lmsplus_outline_collapse_${course.id}`;

  const [treeQuery, setTreeQuery] = useState('');
  const [reorderMode, setReorderMode] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [dragItem, setDragItem] = useState<DragItem | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const [createModal, setCreateModal] = useState<
    | null
    | { type: 'topic' }
    | { type: 'chapter'; topicId: string; topicTitle: string }
    | { type: 'lesson'; chapterId: string; chapterTitle: string }
  >(null);
  const [createTitle, setCreateTitle] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [savingCreate, setSavingCreate] = useState(false);

  const [editModal, setEditModal] = useState<EditModalTarget | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [previewLessonId, setPreviewLessonId] = useState<string | null>(null);

  const [collapsedTopics, setCollapsedTopics] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(collapseStorageKey);
      if (saved) return JSON.parse(saved).topics || {};
    } catch {
      // ignore
    }
    return {};
  });
  const [collapsedChapters, setCollapsedChapters] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(collapseStorageKey);
      if (saved) return JSON.parse(saved).chapters || {};
    } catch {
      // ignore
    }
    return {};
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        collapseStorageKey,
        JSON.stringify({ topics: collapsedTopics, chapters: collapsedChapters })
      );
    } catch {
      // ignore
    }
  }, [collapseStorageKey, collapsedTopics, collapsedChapters]);

  const [confirm, setConfirm] = useState<null | {
    title: string;
    message: string;
    label: string;
    danger?: boolean;
    run: () => Promise<unknown>;
  }>(null);

  const treeReq = useAsync(() => masterApi.getCourseTree(course.id), [course.id]);
  const previewAssetsReq = useAsync(async () => {
    const shell = await teachingApi.studioCourse(course.id).catch(() => null);
    let wikiPages: WikiPageItem[] = Array.isArray(shell?.wiki_pages) ? shell.wiki_pages : [];
    if (!shell?.wiki_pages) {
      try {
        const res = await masterApi.listCourseWiki(course.id);
        wikiPages = res.items || [];
      } catch {
        wikiPages = [];
      }
    }
    return {
      resources: Array.isArray(shell?.resources) ? shell.resources : [],
      wikiPages,
    };
  }, [course.id]);

  const topics = useMemo(() => treeReq.data?.topics || course.topics || [], [treeReq.data?.topics, course.topics]);
  const outline = course.outline;

  const urlNodeId = sp.get('node') || '';
  const selectedNode = useMemo<SelectedNode | null>(() => {
    if (urlNodeId) {
      if (topics.some((t) => t.id === urlNodeId)) return { type: 'topic', id: urlNodeId };
      if (outline.some((ch) => ch.id === urlNodeId)) return { type: 'chapter', id: urlNodeId };
      for (const ch of outline) {
        if (ch.lessons.some((l) => l.id === urlNodeId)) return { type: 'lesson', id: urlNodeId };
      }
    }
    if (outline[0]?.lessons[0]) return { type: 'lesson', id: outline[0].lessons[0].id };
    if (outline[0]) return { type: 'chapter', id: outline[0].id };
    if (topics[0]) return { type: 'topic', id: topics[0].id };
    return null;
  }, [urlNodeId, topics, outline]);

  const selectNode = (id: string) => {
    const next = new URLSearchParams(sp);
    next.set('node', id);
    setSp(next, { replace: true });
  };

  const selectedTopic = selectedNode?.type === 'topic' ? topics.find((t) => t.id === selectedNode.id) || null : null;
  const selectedChapter = selectedNode?.type === 'chapter' ? outline.find((ch) => ch.id === selectedNode.id) || null : null;
  const selectedLessonPair = useMemo(() => {
    if (selectedNode?.type !== 'lesson') return null;
    for (let ci = 0; ci < outline.length; ci += 1) {
      const ch = outline[ci];
      const li = ch.lessons.findIndex((l) => l.id === selectedNode.id);
      if (li >= 0) return { chapter: ch, chapterIndex: ci, lesson: ch.lessons[li], lessonIndex: li };
    }
    return null;
  }, [selectedNode, outline]);

  const previewTarget = useMemo(() => {
    if (!previewLessonId) return null;
    for (const ch of outline) {
      const l = ch.lessons.find((item) => item.id === previewLessonId);
      if (l) return { lesson: l, chapterTitle: ch.title };
    }
    return null;
  }, [previewLessonId, outline]);

  const run = async (fn: () => Promise<unknown>, success: string): Promise<boolean> => {
    try {
      await fn();
      toast({ tone: 'success', title: success });
      onChanged();
      return true;
    } catch (e) {
      toast({ tone: 'error', title: 'Thao tác không thành công', detail: errMsg(e) });
      return false;
    }
  };

  const persistTreeOrder = async (
    nextTopics: typeof topics,
    nextOutline: OutlineChapter[],
    successTitle: string
  ) => {
    if (savingOrder) return;
    const prevTreeData = treeReq.data;
    const prevOutline = outline;
    const activeTopics = nextTopics.filter((t) => t.status !== 'ARCHIVED');
    const activeTopicIds = new Set(activeTopics.map((t) => t.id));

    const payload = {
      topics: activeTopics.map((t) => ({
        id: t.id,
        chapters: nextOutline
          .filter((ch) => ch.topic_id === t.id && ch.status !== 'ARCHIVED')
          .map((ch) => ({
            id: ch.id,
            lesson_ids: ch.lessons
              .filter((l) => l.publish_status !== 'ARCHIVED')
              .map((l) => l.id),
          })),
      })),
      ungrouped_chapters: nextOutline
        .filter((ch) => (!ch.topic_id || !activeTopicIds.has(ch.topic_id)) && ch.status !== 'ARCHIVED')
        .map((ch) => ({
          id: ch.id,
          lesson_ids: ch.lessons
            .filter((l) => l.publish_status !== 'ARCHIVED')
            .map((l) => l.id),
        })),
    };

    if (treeReq.data) {
      treeReq.setData({ course_id: course.id, topics: nextTopics as typeof treeReq.data.topics });
    }
    setOutline(nextOutline);
    setSavingOrder(true);
    try {
      const r = await masterApi.reorderCourseTree(course.id, payload);
      treeReq.setData({ course_id: course.id, topics: r.topics });
      toast({ tone: 'success', title: successTitle });
      onChanged();
    } catch (e) {
      if (prevTreeData) treeReq.setData(prevTreeData);
      setOutline(prevOutline);
      toast({ tone: 'error', title: 'Không lưu được thứ tự', detail: errMsg(e) });
    } finally {
      setSavingOrder(false);
    }
  };

  const clearDragState = () => {
    setDragItem(null);
    setDropTarget(null);
  };

  const resolveDropPosition = (
    e: React.DragEvent<HTMLElement>,
    targetType: 'topic' | 'chapter' | 'lesson',
    targetId: string,
    allowInside: boolean
  ): DropTarget['position'] | null => {
    if (!dragItem) return null;
    if (dragItem.type === targetType) {
      if (dragItem.id === targetId) return null;
      const rect = e.currentTarget.getBoundingClientRect();
      return e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    }
    if (allowInside && dragItem.type === 'chapter' && targetType === 'topic') return 'inside';
    if (allowInside && dragItem.type === 'lesson' && targetType === 'chapter') return 'inside';
    return null;
  };

  const handleDragStart = (e: React.DragEvent<HTMLElement>, item: DragItem) => {
    if (!canManage || !reorderMode || savingOrder) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.id);
    setDragItem(item);
  };

  const handleDragOver = (
    e: React.DragEvent<HTMLElement>,
    targetType: 'topic' | 'chapter' | 'lesson',
    targetId: string,
    allowInside: boolean
  ) => {
    const position = resolveDropPosition(e, targetType, targetId, allowInside);
    if (!position) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (
      !dropTarget ||
      dropTarget.type !== targetType ||
      dropTarget.id !== targetId ||
      dropTarget.position !== position
    ) {
      setDropTarget({ type: targetType, id: targetId, position });
    }
  };

  const handleDrop = (
    e: React.DragEvent<HTMLElement>,
    targetType: 'topic' | 'chapter' | 'lesson',
    targetId: string,
    allowInside: boolean
  ) => {
    const position = resolveDropPosition(e, targetType, targetId, allowInside);
    const currentDrag = dragItem;
    if (!position || !currentDrag) {
      clearDragState();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    clearDragState();

    const curActiveTopics = topics.filter((t) => t.status !== 'ARCHIVED');
    const curActiveTopicIds = new Set(curActiveTopics.map((t) => t.id));

    if (currentDrag.type === 'topic' && targetType === 'topic') {
      const fromIdx = curActiveTopics.findIndex((t) => t.id === currentDrag.id);
      if (fromIdx < 0) return;
      const moved = curActiveTopics[fromIdx];
      const remaining = curActiveTopics.filter((t) => t.id !== currentDrag.id);
      const targetIdx = remaining.findIndex((t) => t.id === targetId);
      if (targetIdx < 0) return;
      remaining.splice(position === 'before' ? targetIdx : targetIdx + 1, 0, moved);
      if (sameIds(curActiveTopics.map((t) => t.id), remaining.map((t) => t.id))) return;
      const archivedTopics = topics.filter((t) => t.status === 'ARCHIVED');
      const nextTopics = [...remaining, ...archivedTopics];
      const reorderedOutline = [
        ...remaining.flatMap((t) => outline.filter((ch) => ch.topic_id === t.id)),
        ...outline.filter((ch) => !ch.topic_id || !curActiveTopicIds.has(ch.topic_id)),
      ];
      persistTreeOrder(nextTopics, reorderedOutline, 'Đã lưu thứ tự chủ đề');
      return;
    }

    if (currentDrag.type === 'chapter' && (targetType === 'chapter' || targetType === 'topic')) {
      const movedChapter = outline.find((ch) => ch.id === currentDrag.id);
      if (!movedChapter || movedChapter.status === 'ARCHIVED') return;
      const targetChapter = targetType === 'chapter' ? outline.find((ch) => ch.id === targetId) : null;
      const nextTopicId =
        targetType === 'topic'
          ? targetId
          : targetChapter?.topic_id && curActiveTopicIds.has(targetChapter.topic_id)
            ? targetChapter.topic_id
            : null;
      const updatedChapter: OutlineChapter = { ...movedChapter, topic_id: nextTopicId };
      const remaining = outline.filter((ch) => ch.id !== currentDrag.id);

      let insertAt = remaining.length;
      if (position === 'inside') {
        let lastIdx = -1;
        remaining.forEach((ch, idx) => {
          if (ch.topic_id === nextTopicId && ch.status !== 'ARCHIVED') lastIdx = idx;
        });
        insertAt = lastIdx >= 0 ? lastIdx + 1 : remaining.length;
        setCollapsedTopics((p) => ({ ...p, [targetId]: false }));
      } else {
        const targetIdx = remaining.findIndex((ch) => ch.id === targetId);
        if (targetIdx < 0) return;
        insertAt = position === 'before' ? targetIdx : targetIdx + 1;
      }

      remaining.splice(insertAt, 0, updatedChapter);
      const prevActiveIds = outline.filter((ch) => ch.status !== 'ARCHIVED').map((ch) => ch.id);
      const nextActiveIds = remaining.filter((ch) => ch.status !== 'ARCHIVED').map((ch) => ch.id);
      const prevNormTopic =
        movedChapter.topic_id && curActiveTopicIds.has(movedChapter.topic_id) ? movedChapter.topic_id : null;
      if (prevNormTopic === nextTopicId && sameIds(prevActiveIds, nextActiveIds)) return;

      persistTreeOrder(topics, remaining, 'Đã lưu thứ tự chương');
      return;
    }

    if (currentDrag.type === 'lesson' && (targetType === 'lesson' || targetType === 'chapter')) {
      const sourceChapter = outline.find((ch) => ch.lessons.some((l) => l.id === currentDrag.id));
      const movedLesson = sourceChapter?.lessons.find((l) => l.id === currentDrag.id);
      if (!sourceChapter || !movedLesson || movedLesson.publish_status === 'ARCHIVED') return;

      const targetChapter =
        targetType === 'chapter'
          ? outline.find((ch) => ch.id === targetId)
          : outline.find((ch) => ch.lessons.some((l) => l.id === targetId));
      if (!targetChapter || targetChapter.status === 'ARCHIVED') return;

      const nextOutline = outline.map((ch) => {
        if (ch.id === sourceChapter.id && ch.id === targetChapter.id) {
          const remaining = ch.lessons.filter((l) => l.id !== currentDrag.id);
          if (position === 'inside') {
            const activeCount = remaining.filter((l) => l.publish_status !== 'ARCHIVED').length;
            remaining.splice(activeCount, 0, movedLesson);
          } else {
            const targetIdx = remaining.findIndex((l) => l.id === targetId);
            if (targetIdx < 0) return ch;
            remaining.splice(position === 'before' ? targetIdx : targetIdx + 1, 0, movedLesson);
          }
          return { ...ch, lessons: remaining };
        }
        if (ch.id === sourceChapter.id) {
          return { ...ch, lessons: ch.lessons.filter((l) => l.id !== currentDrag.id) };
        }
        if (ch.id === targetChapter.id) {
          const nextLessons = [...ch.lessons];
          if (position === 'inside') {
            const activeCount = nextLessons.filter((l) => l.publish_status !== 'ARCHIVED').length;
            nextLessons.splice(activeCount, 0, movedLesson);
          } else {
            const targetIdx = nextLessons.findIndex((l) => l.id === targetId);
            if (targetIdx < 0) return ch;
            nextLessons.splice(position === 'before' ? targetIdx : targetIdx + 1, 0, movedLesson);
          }
          return { ...ch, lessons: nextLessons };
        }
        return ch;
      });

      if (sourceChapter.id === targetChapter.id) {
        const prevIds = sourceChapter.lessons.filter((l) => l.publish_status !== 'ARCHIVED').map((l) => l.id);
        const nextIds = (nextOutline.find((ch) => ch.id === targetChapter.id)?.lessons || [])
          .filter((l) => l.publish_status !== 'ARCHIVED')
          .map((l) => l.id);
        if (sameIds(prevIds, nextIds)) return;
      } else {
        setCollapsedChapters((p) => ({ ...p, [targetChapter.id]: false }));
      }

      persistTreeOrder(topics, nextOutline, 'Đã lưu thứ tự bài học');
    }
  };

  const getDropRowStyle = (type: 'topic' | 'chapter' | 'lesson', id: string): React.CSSProperties => {
    const isDragging = dragItem?.type === type && dragItem.id === id;
    const isTarget = dropTarget?.type === type && dropTarget.id === id;
    return {
      opacity: isDragging ? 0.45 : 1,
      boxShadow:
        isTarget && dropTarget.position === 'before'
          ? 'inset 0 2px 0 0 var(--brand-primary)'
          : isTarget && dropTarget.position === 'after'
            ? 'inset 0 -2px 0 0 var(--brand-primary)'
            : undefined,
      background: isTarget && dropTarget.position === 'inside' ? 'var(--brand-tint)' : undefined,
      outline: isTarget && dropTarget.position === 'inside' ? '1px dashed var(--brand-primary)' : undefined,
      outlineOffset: isTarget && dropTarget.position === 'inside' ? -1 : undefined,
      transition: 'opacity 120ms ease',
    };
  };

  const openAddTopicForm = () => {
    setCreateTitle(`Chủ đề ${topics.length + 1}: `);
    setCreateDescription('');
    setCreateModal({ type: 'topic' });
  };

  const openAddChapterForm = (topicId: string) => {
    const tp = topics.find((t) => t.id === topicId);
    setCreateTitle(`Chương ${outline.length + 1}: `);
    setCreateDescription('');
    setCreateModal({ type: 'chapter', topicId, topicTitle: tp?.title || '' });
  };

  const openAddLessonForm = (chapter: OutlineChapter) => {
    const ci = outline.findIndex((c) => c.id === chapter.id);
    setCreateTitle(`Bài ${(ci >= 0 ? ci : 0) + 1}.${chapter.lessons.length + 1}: `);
    setCreateDescription('');
    setCreateModal({ type: 'lesson', chapterId: chapter.id, chapterTitle: chapter.title });
  };

  const openEditTopicModal = (tp: { id: string; title: string; description?: string }) => {
    setEditTitle(tp.title);
    setEditDescription(tp.description || '');
    setEditModal({ type: 'topic', id: tp.id, title: tp.title, description: tp.description || '' });
  };

  const openEditChapterModal = (ch: OutlineChapter) => {
    const parentTopic = topics.find((t) => t.id === ch.topic_id);
    setEditTitle(ch.title);
    setEditDescription(ch.description || '');
    setEditModal({
      type: 'chapter',
      id: ch.id,
      title: ch.title,
      description: ch.description || '',
      topicTitle: parentTopic?.title,
    });
  };

  const openEditLessonModal = (l: OutlineLesson, chapterTitle?: string) => {
    setEditTitle(l.title);
    setEditDescription(l.description || '');
    setEditModal({
      type: 'lesson',
      id: l.id,
      title: l.title,
      description: l.description || '',
      chapterTitle,
    });
  };

  const submitCreateModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createModal || savingCreate) return;
    const title = normalizeSubmittedTitle(createTitle);
    const description = createDescription.trim() || undefined;
    if (createModal.type === 'topic' ? title.length < 2 : !title) return;

    setSavingCreate(true);
    try {
      if (createModal.type === 'topic') {
        const created = await masterApi.createTopic(course.id, { title, description });
        setCreateModal(null);
        toast({ tone: 'success', title: 'Đã thêm chủ đề mới' });
        treeReq.reload();
        onChanged();
        if (created?.id) selectNode(created.id);
      } else if (createModal.type === 'chapter') {
        await teachingApi.createChapter(course.id, {
          title,
          topic_id: createModal.topicId,
          description,
        });
        setCollapsedTopics((p) => ({ ...p, [createModal.topicId]: false }));
        setCreateModal(null);
        toast({ tone: 'success', title: 'Đã thêm chương mới' });
        treeReq.reload();
        onChanged();
      } else {
        await teachingApi.createLesson(createModal.chapterId, { title, description });
        setCollapsedChapters((p) => ({ ...p, [createModal.chapterId]: false }));
        setCreateModal(null);
        toast({
          tone: 'success',
          title: 'Đã thêm bài học',
          detail: 'Bạn có thể nhấn Soạn bài để mở Lesson Studio.',
        });
        onChanged();
      }
    } catch (ex) {
      toast({
        tone: 'error',
        title:
          createModal.type === 'topic'
            ? 'Không thêm được chủ đề'
            : createModal.type === 'chapter'
              ? 'Không thêm được chương'
              : 'Không thêm được bài học',
        detail: errMsg(ex),
      });
    } finally {
      setSavingCreate(false);
    }
  };

  const submitEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal || savingEdit) return;
    const title = normalizeSubmittedTitle(editTitle);
    const description = editDescription.trim();
    if (editModal.type === 'topic' ? title.length < 2 : !title) return;

    setSavingEdit(true);
    let ok = false;
    if (editModal.type === 'topic') {
      ok = await run(
        () => masterApi.updateTopic(editModal.id, { title, description }).then(() => treeReq.reload()),
        'Đã cập nhật chủ đề'
      );
    } else if (editModal.type === 'chapter') {
      ok = await run(() => teachingApi.updateChapter(editModal.id, { title, description }), 'Đã cập nhật chương');
    } else {
      ok = await run(() => teachingApi.updateLesson(editModal.id, { title, description }), 'Đã cập nhật bài học');
    }
    setSavingEdit(false);
    if (ok) setEditModal(null);
  };

  const expandAll = () => {
    setCollapsedTopics({});
    setCollapsedChapters({});
  };

  const collapseAll = () => {
    const nextT: Record<string, boolean> = {};
    for (const tp of topics) nextT[tp.id] = true;
    const nextC: Record<string, boolean> = {};
    for (const ch of outline) nextC[ch.id] = true;
    setCollapsedTopics(nextT);
    setCollapsedChapters(nextC);
  };

  const topicIdSet = new Set(topics.map((t) => t.id));
  const ungroupedChapters = outline.filter((ch) => !ch.topic_id || !topicIdSet.has(ch.topic_id));
  const totalOutlineLessons = outline.reduce((sum, ch) => sum + ch.lessons.length, 0);

  const normalizedQuery = normalizeViText(treeQuery);
  const isFiltering = normalizedQuery.length > 0;
  const matchesText = (txt: string) => !isFiltering || normalizeViText(txt).includes(normalizedQuery);

  const visibleNodes = useMemo<FlatNavNode[]>(() => {
    const acc: FlatNavNode[] = [];
    for (const tp of topics) {
      const topicChapters = outline.filter((ch) => ch.topic_id === tp.id);
      const topicMatches = matchesText(tp.title);
      const matchingChapters = topicChapters.filter(
        (ch) => topicMatches || matchesText(ch.title) || ch.lessons.some((l) => matchesText(l.title))
      );
      if (isFiltering && !topicMatches && matchingChapters.length === 0) continue;
      acc.push({ key: tp.id, type: 'topic', id: tp.id });
      const tpCollapsed = !isFiltering && Boolean(collapsedTopics[tp.id]);
      if (!tpCollapsed) {
        for (const ch of matchingChapters) {
          const chMatches = topicMatches || matchesText(ch.title);
          acc.push({ key: ch.id, type: 'chapter', id: ch.id });
          const chCollapsed = !isFiltering && Boolean(collapsedChapters[ch.id]);
          if (!chCollapsed) {
            for (const l of ch.lessons) {
              if (!isFiltering || chMatches || matchesText(l.title)) {
                acc.push({ key: l.id, type: 'lesson', id: l.id });
              }
            }
          }
        }
      }
    }
    for (const ch of ungroupedChapters) {
      const chMatches = matchesText(ch.title);
      const anyLessonMatches = ch.lessons.some((l) => matchesText(l.title));
      if (isFiltering && !chMatches && !anyLessonMatches) continue;
      acc.push({ key: ch.id, type: 'chapter', id: ch.id });
      const chCollapsed = !isFiltering && Boolean(collapsedChapters[ch.id]);
      if (!chCollapsed) {
        for (const l of ch.lessons) {
          if (!isFiltering || chMatches || matchesText(l.title)) {
            acc.push({ key: l.id, type: 'lesson', id: l.id });
          }
        }
      }
    }
    return acc;
  }, [topics, outline, ungroupedChapters, collapsedTopics, collapsedChapters, normalizedQuery, isFiltering]);

  const handleTreeKeyDown = (e: React.KeyboardEvent, node: FlatNavNode) => {
    const idx = visibleNodes.findIndex((n) => n.id === node.id);
    if (e.key === 'ArrowDown' && idx >= 0 && idx < visibleNodes.length - 1) {
      e.preventDefault();
      selectNode(visibleNodes[idx + 1].id);
    } else if (e.key === 'ArrowUp' && idx > 0) {
      e.preventDefault();
      selectNode(visibleNodes[idx - 1].id);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (node.type === 'topic') setCollapsedTopics((p) => ({ ...p, [node.id]: false }));
      if (node.type === 'chapter') setCollapsedChapters((p) => ({ ...p, [node.id]: false }));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (node.type === 'topic') setCollapsedTopics((p) => ({ ...p, [node.id]: true }));
      if (node.type === 'chapter') setCollapsedChapters((p) => ({ ...p, [node.id]: true }));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      selectNode(node.id);
    }
  };

  const renderChapterBranch = (
    ch: OutlineChapter,
    indentUnderTopic: boolean,
    parentTopicMatched: boolean,
    groupTopicId: string | null
  ) => {
    const chMatches = parentTopicMatched || matchesText(ch.title);
    const matchingLessons = ch.lessons.filter((l) => !isFiltering || chMatches || matchesText(l.title));
    if (isFiltering && !chMatches && matchingLessons.length === 0) return null;

    const isCollapsed = !isFiltering && Boolean(collapsedChapters[ch.id]);
    const isSelected = selectedNode?.type === 'chapter' && selectedNode.id === ch.id;
    const chDraggable = canManage && reorderMode && ch.status !== 'ARCHIVED' && !savingOrder;
    const chIndent = indentUnderTopic ? 24 : 0;
    const lessonIndent = indentUnderTopic ? 65 : 40;

    return (
      <div key={ch.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div
          className={`trn-outline-row trn-outline-row--chapter${isSelected ? ' is-selected' : ''}`}
          draggable={chDraggable}
          onDragStart={(e) => handleDragStart(e, { type: 'chapter', id: ch.id, fromTopicId: groupTopicId })}
          onDragOver={(e) => ch.status !== 'ARCHIVED' && handleDragOver(e, 'chapter', ch.id, true)}
          onDrop={(e) => ch.status !== 'ARCHIVED' && handleDrop(e, 'chapter', ch.id, true)}
          onDragEnd={clearDragState}
          style={{
            marginLeft: chIndent,
            cursor: chDraggable ? 'grab' : undefined,
            ...getDropRowStyle('chapter', ch.id),
          }}
        >
          {chDraggable && (
            <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)', paddingLeft: 4, flexShrink: 0 }}>
              <IconGripVertical size={13} />
            </span>
          )}
          <button
            type="button"
            className={`trn-tree-node${isSelected ? ' is-selected' : ''}`}
            style={{ cursor: chDraggable ? 'grab' : undefined }}
            onClick={() => selectNode(ch.id)}
            onKeyDown={(e) => handleTreeKeyDown(e, { key: ch.id, type: 'chapter', id: ch.id })}
            aria-current={isSelected ? 'true' : undefined}
          >
            <span
              role="button"
              tabIndex={-1}
              aria-label={isCollapsed ? `Mở rộng ${ch.title}` : `Thu gọn ${ch.title}`}
              onClick={(e) => {
                e.stopPropagation();
                setCollapsedChapters((p) => ({ ...p, [ch.id]: !p[ch.id] }));
              }}
              style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)' }}
            >
              {isCollapsed ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
            </span>
            <IconLayers size={14} />
            <span className="trn-tree-node__label trn-tree-node__label--inline" title={ch.title}>{ch.title}</span>
            {!reorderMode && (
              <span className="trn-outline-inline-meta">({ch.lessons.length} bài)</span>
            )}
            {ch.status === 'ARCHIVED' && <Badge kind="lesson" value="ARCHIVED" />}
          </button>
          {!reorderMode && canManage && (
            <div className="trn-outline-actions">
              {ch.status !== 'ARCHIVED' && (
                <button
                  type="button"
                  className="trn-outline-act"
                  title="Thêm bài học vào chương này"
                  aria-label={`Thêm bài học vào ${ch.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    openAddLessonForm(ch);
                  }}
                >
                  <IconPlus size={14} />
                </button>
              )}
              <button
                type="button"
                className="trn-outline-act"
                title="Chỉnh sửa chương"
                aria-label={`Sửa ${ch.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openEditChapterModal(ch);
                }}
              >
                <IconEdit size={14} />
              </button>
              {ch.status === 'ARCHIVED' ? (
                <button
                  type="button"
                  className="trn-outline-act"
                  title="Khôi phục chương"
                  aria-label={`Khôi phục ${ch.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    run(() => teachingApi.updateChapter(ch.id, { status: 'PUBLISHED' }), 'Đã khôi phục chương');
                  }}
                >
                  <IconRestore size={14} />
                </button>
              ) : (
                <button
                  type="button"
                  className="trn-outline-act"
                  title="Lưu trữ chương"
                  aria-label={`Lưu trữ ${ch.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirm({
                      title: `Lưu trữ chương "${ch.title}"?`,
                      message: 'Chương và các bài học bên trong sẽ bị ẩn với học viên. Dữ liệu tiến độ được giữ nguyên.',
                      label: 'Lưu trữ',
                      run: () => teachingApi.updateChapter(ch.id, { status: 'ARCHIVED' }),
                    });
                  }}
                >
                  <IconArchiveBox size={14} />
                </button>
              )}
              <button
                type="button"
                className="trn-outline-act trn-outline-act--danger"
                title="Xóa chương"
                aria-label={`Xóa ${ch.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirm({
                    title: `Xóa chương "${ch.title}"?`,
                    message: 'Chỉ xóa được khi chương chưa có bài học đã xuất bản hoặc dữ liệu học tập.',
                    label: 'Xóa chương',
                    danger: true,
                    run: () => teachingApi.deleteChapter(ch.id),
                  });
                }}
              >
                <IconTrash size={14} />
              </button>
            </div>
          )}
        </div>

        {!isCollapsed && (
          <>
            {matchingLessons.map((l) => {
              const isLSel = selectedNode?.type === 'lesson' && selectedNode.id === l.id;
              const lDraggable = canManage && reorderMode && l.publish_status !== 'ARCHIVED' && !savingOrder;
              return (
                <div
                  key={l.id}
                  className={`trn-outline-row trn-outline-row--lesson${isLSel ? ' is-selected' : ''}`}
                  draggable={lDraggable}
                  onClick={() => selectNode(l.id)}
                  onDragStart={(e) => handleDragStart(e, { type: 'lesson', id: l.id, fromChapterId: ch.id })}
                  onDragOver={(e) => l.publish_status !== 'ARCHIVED' && handleDragOver(e, 'lesson', l.id, false)}
                  onDrop={(e) => l.publish_status !== 'ARCHIVED' && handleDrop(e, 'lesson', l.id, false)}
                  onDragEnd={clearDragState}
                  style={{
                    marginLeft: lessonIndent,
                    cursor: lDraggable ? 'grab' : 'pointer',
                    ...getDropRowStyle('lesson', l.id),
                  }}
                >
                  {lDraggable && (
                    <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)', paddingLeft: 4, flexShrink: 0 }}>
                      <IconGripVertical size={13} />
                    </span>
                  )}
                  <div className="trn-outline-lesson-main">
                    <button
                      type="button"
                      className={`trn-tree-node${isLSel ? ' is-selected' : ''}`}
                      style={{ cursor: lDraggable ? 'grab' : undefined }}
                      onClick={(e) => {
                        e.stopPropagation();
                        selectNode(l.id);
                      }}
                      onKeyDown={(e) => handleTreeKeyDown(e, { key: l.id, type: 'lesson', id: l.id })}
                      aria-current={isLSel ? 'true' : undefined}
                    >
                      <IconFile size={13} />
                      <span className="trn-tree-node__label trn-tree-node__label--inline" title={l.title}>{l.title}</span>
                      {!reorderMode && (
                        l.publish_status === 'ARCHIVED' ? (
                          <Badge kind="lesson" value="ARCHIVED" />
                        ) : l.has_unpublished_changes ? (
                          <Tone tone="warning">Nháp</Tone>
                        ) : (
                          <Badge kind="lesson" value="PUBLISHED" />
                        )
                      )}
                    </button>
                    {!reorderMode && course.capabilities.can_edit_draft && (
                      <Link
                        className="trn-outline-compose-link"
                        to={`/teaching/lessons/${l.id}`}
                        title="Soạn bài trong Lesson Studio"
                        onClick={(e) => e.stopPropagation()}
                      >
                        Soạn bài
                      </Link>
                    )}
                  </div>
                  {!reorderMode && (
                    <div className="trn-outline-actions">
                      <button
                        type="button"
                        className="trn-outline-act"
                        title="Xem trước bài giảng"
                        aria-label={`Xem bài giảng ${l.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewLessonId(l.id);
                        }}
                      >
                        <IconEye size={14} />
                      </button>
                      {canEditLessonTitle && (
                        <button
                          type="button"
                          className="trn-outline-act"
                          title="Chỉnh sửa bài học"
                          aria-label={`Sửa ${l.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditLessonModal(l, ch.title);
                          }}
                        >
                          <IconEdit size={14} />
                        </button>
                      )}
                      {canManage && (
                        l.publish_status === 'ARCHIVED' ? (
                          <button
                            type="button"
                            className="trn-outline-act"
                            title="Khôi phục bài học"
                            aria-label={`Khôi phục ${l.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              run(() => teachingApi.restoreLesson(l.id), 'Đã khôi phục bài học');
                            }}
                          >
                            <IconRestore size={14} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="trn-outline-act"
                            title="Lưu trữ bài học"
                            aria-label={`Lưu trữ ${l.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirm({
                                title: `Lưu trữ bài học "${l.title}"?`,
                                message: 'Bài học sẽ bị ẩn khỏi học viên nhưng tiến độ học tập vẫn được giữ lại.',
                                label: 'Lưu trữ',
                                run: () => teachingApi.archiveLesson(l.id),
                              });
                            }}
                          >
                            <IconArchiveBox size={14} />
                          </button>
                        )
                      )}
                      {canManage && (
                        <button
                          type="button"
                          className="trn-outline-act trn-outline-act--danger"
                          title="Xóa bài học"
                          aria-label={`Xóa ${l.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirm({
                              title: `Xóa bài học "${l.title}"?`,
                              message:
                                l.published_version > 0
                                  ? 'Bài học đã từng được xuất bản nên không thể xóa — hệ thống sẽ yêu cầu lưu trữ thay thế.'
                                  : 'Bài học chưa xuất bản sẽ bị xóa vĩnh viễn cùng toàn bộ bản nháp.',
                              label: 'Xóa bài',
                              danger: true,
                              run: () => teachingApi.deleteLesson(l.id),
                            });
                          }}
                        >
                          <IconTrash size={13} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {course.capabilities.can_manage && isContentLocked && (
        <div className="t-notice">
          {course.lifecycle_status === 'PENDING_APPROVAL'
            ? 'Môn học đã ngừng áp dụng — tạm khóa chỉnh sửa cây nội dung.'
            : 'Phiên bản môn học này đã ngừng áp dụng — chỉ xem.'}
        </div>
      )}

      <div className="trn-master-detail trn-master-detail--tree-main">
        {/* Main Left Pane: Interactive Outline Tree */}
        <section className="trn-master-pane" aria-label="Cây đề cương môn học">
          <div className="trn-master-pane__toolbar">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                <strong style={{ fontSize: 18 }}>Đề cương &amp; Bài giảng</strong>
                <span className="t-muted tabular-nums" style={{ fontSize: 12.5 }}>
                  {topics.length} chủ đề · {outline.length} chương · {totalOutlineLessons} bài học
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Btn small variant="ghost" onClick={expandAll}>Mở hết</Btn>
                <Btn small variant="ghost" onClick={collapseAll}>Gập hết</Btn>
                {canManage && (
                  <>
                    <Btn
                      small
                      variant={reorderMode ? 'primary' : 'secondary'}
                      onClick={() => {
                        setReorderMode((v) => !v);
                        clearDragState();
                      }}
                      title="Bật/tắt kéo thả sắp xếp chủ đề, chương và bài"
                    >
                      <IconSortOrder size={14} /> {reorderMode ? 'Xong sắp xếp' : 'Sắp xếp'}
                    </Btn>
                    <Btn
                      small
                      variant="primary"
                      icon={<IconPlus size={14} />}
                      onClick={openAddTopicForm}
                    >
                      Chủ đề
                    </Btn>
                  </>
                )}
              </div>
            </div>

            <SearchInput
              value={treeQuery}
              onChange={setTreeQuery}
              placeholder="Tìm chủ đề, chương, bài học..."
              label="Tìm trong cây đề cương"
            />

            {canManage && reorderMode && (
              <div
                style={{
                  fontSize: 12,
                  padding: '6px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--brand-tint)',
                  color: 'var(--brand-ink)',
                }}
              >
                Kéo thả chủ đề, chương hoặc bài học để đổi vị trí.
              </div>
            )}
          </div>

          <div className="trn-master-pane__scroll" role="tree" aria-label="Cấu trúc đề cương">
            {topics.length === 0 && outline.length === 0 ? (
              <EmptyState
                title="Chưa có chủ đề hoặc chương nào"
                text="Nhấn nút + Chủ đề ở góc trên bên phải để bắt đầu xây dựng đề cương môn học."
                action={
                  canManage ? (
                    <Btn small variant="primary" icon={<IconPlus size={14} />} onClick={openAddTopicForm}>
                      Thêm chủ đề đầu tiên
                    </Btn>
                  ) : undefined
                }
              />
            ) : (
              <>
                {topics.map((tp) => {
                  const topicChapters = outline.filter((ch) => ch.topic_id === tp.id);
                  const tpMatches = matchesText(tp.title);
                  const hasMatchingChild = topicChapters.some(
                    (ch) => matchesText(ch.title) || ch.lessons.some((l) => matchesText(l.title))
                  );
                  if (isFiltering && !tpMatches && !hasMatchingChild) return null;

                  const isCollapsed = !isFiltering && Boolean(collapsedTopics[tp.id]);
                  const isSelected = selectedNode?.type === 'topic' && selectedNode.id === tp.id;
                  const tpDraggable = canManage && reorderMode && tp.status !== 'ARCHIVED' && !savingOrder;

                  return (
                    <div key={tp.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <div
                        className={`trn-outline-row trn-outline-row--topic${isSelected ? ' is-selected' : ''}`}
                        draggable={tpDraggable}
                        onDragStart={(e) => handleDragStart(e, { type: 'topic', id: tp.id })}
                        onDragOver={(e) => tp.status !== 'ARCHIVED' && handleDragOver(e, 'topic', tp.id, true)}
                        onDrop={(e) => tp.status !== 'ARCHIVED' && handleDrop(e, 'topic', tp.id, true)}
                        onDragEnd={clearDragState}
                        style={{
                          cursor: tpDraggable ? 'grab' : undefined,
                          ...getDropRowStyle('topic', tp.id),
                        }}
                      >
                        {tpDraggable && (
                          <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)', paddingLeft: 4, flexShrink: 0 }}>
                            <IconGripVertical size={13} />
                          </span>
                        )}
                        <button
                          type="button"
                          className={`trn-tree-node${isSelected ? ' is-selected' : ''}`}
                          style={{ cursor: tpDraggable ? 'grab' : undefined }}
                          onClick={() => selectNode(tp.id)}
                          onKeyDown={(e) => handleTreeKeyDown(e, { key: tp.id, type: 'topic', id: tp.id })}
                          aria-current={isSelected ? 'true' : undefined}
                        >
                          <span
                            role="button"
                            tabIndex={-1}
                            aria-label={isCollapsed ? `Mở rộng ${tp.title}` : `Thu gọn ${tp.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setCollapsedTopics((p) => ({ ...p, [tp.id]: !p[tp.id] }));
                            }}
                            style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)' }}
                          >
                            {isCollapsed ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
                          </span>
                          <IconFolderTree size={14} />
                          <span className="trn-tree-node__label trn-tree-node__label--inline" title={tp.title}>{tp.title}</span>
                          {!reorderMode && (
                            <span className="trn-outline-inline-meta">({topicChapters.length} chương)</span>
                          )}
                          {tp.status === 'ARCHIVED' && <Badge kind="lesson" value="ARCHIVED" />}
                        </button>
                        {!reorderMode && canManage && (
                          <div className="trn-outline-actions">
                            <button
                              type="button"
                              className="trn-outline-act"
                              title="Thêm chương vào chủ đề này"
                              aria-label={`Thêm chương vào ${tp.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openAddChapterForm(tp.id);
                              }}
                            >
                              <IconPlus size={14} />
                            </button>
                            <button
                              type="button"
                              className="trn-outline-act"
                              title="Chỉnh sửa chủ đề"
                              aria-label={`Sửa ${tp.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditTopicModal(tp);
                              }}
                            >
                              <IconEdit size={14} />
                            </button>
                            <button
                              type="button"
                              className="trn-outline-act trn-outline-act--danger"
                              title="Xóa chủ đề"
                              aria-label={`Xóa ${tp.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirm({
                                  title: `Xóa chủ đề "${tp.title}"?`,
                                  message: 'Chủ đề sẽ bị xóa; các chương gắn với chủ đề này sẽ chuyển về danh sách chương chung.',
                                  label: 'Xóa chủ đề',
                                  danger: true,
                                  run: async () => {
                                    await masterApi.deleteTopic(tp.id);
                                    treeReq.reload();
                                  },
                                });
                              }}
                            >
                              <IconTrash size={14} />
                            </button>
                          </div>
                        )}
                      </div>

                      {!isCollapsed && topicChapters.map((ch) => renderChapterBranch(ch, true, tpMatches, tp.id))}
                    </div>
                  );
                })}

                {ungroupedChapters.map((ch) => renderChapterBranch(ch, false, false, null))}
              </>
            )}
          </div>
        </section>

        {/* Compact Right Sticky Inspector */}
        <aside className="trn-detail-pane" aria-label="Xem nhanh mục đang chọn">
          {!selectedNode && (
            <Card title="Thông tin chi tiết">
              <p className="t-muted t-small" style={{ margin: 0 }}>
                Chọn một chủ đề, chương hoặc bài học bên trái để xem thông tin nhanh.
              </p>
            </Card>
          )}

          {selectedTopic && (() => {
            const topicChapters = outline.filter((ch) => ch.topic_id === selectedTopic.id);
            const lessonSum = topicChapters.reduce((sum, ch) => sum + ch.lessons.length, 0);
            return (
              <Card
                title={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                    <ContentTypeSymbol kind="department" size="sm" />
                    <span style={{ minWidth: 0, overflowWrap: 'break-word' }}>{selectedTopic.title}</span>
                    {selectedTopic.status === 'ARCHIVED' && <Badge kind="lesson" value="ARCHIVED" />}
                  </span>
                }
                actions={
                  canManage && (
                    <div className="trn-outline-detail-actions">
                      <button
                        type="button"
                        className="trn-outline-act"
                        title="Chỉnh sửa chủ đề"
                        aria-label={`Sửa ${selectedTopic.title}`}
                        onClick={() => openEditTopicModal(selectedTopic)}
                      >
                        <IconEdit size={14} />
                      </button>
                      {selectedTopic.status === 'ARCHIVED' ? (
                        <button
                          type="button"
                          className="trn-outline-act"
                          title="Khôi phục chủ đề"
                          aria-label={`Khôi phục ${selectedTopic.title}`}
                          onClick={() =>
                            run(
                              () => masterApi.updateTopic(selectedTopic.id, { status: 'PUBLISHED' }).then(() => treeReq.reload()),
                              'Đã khôi phục chủ đề'
                            )
                          }
                        >
                          <IconRestore size={14} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="trn-outline-act"
                          title="Lưu trữ chủ đề"
                          aria-label={`Lưu trữ ${selectedTopic.title}`}
                          onClick={() =>
                            setConfirm({
                              title: `Lưu trữ chủ đề "${selectedTopic.title}"?`,
                              message: 'Chủ đề sẽ chuyển sang trạng thái lưu trữ.',
                              label: 'Lưu trữ',
                              run: async () => {
                                await masterApi.updateTopic(selectedTopic.id, { status: 'ARCHIVED' });
                                treeReq.reload();
                              },
                            })
                          }
                        >
                          <IconArchiveBox size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="trn-outline-act trn-outline-act--danger"
                        title="Xóa chủ đề"
                        aria-label={`Xóa ${selectedTopic.title}`}
                        onClick={() =>
                          setConfirm({
                            title: `Xóa chủ đề "${selectedTopic.title}"?`,
                            message: 'Chủ đề sẽ bị xóa; các chương gắn với chủ đề này sẽ chuyển về danh sách chương chung.',
                            label: 'Xóa chủ đề',
                            danger: true,
                            run: async () => {
                              await masterApi.deleteTopic(selectedTopic.id);
                              treeReq.reload();
                            },
                          })
                        }
                      >
                        <IconTrash size={14} />
                      </button>
                    </div>
                  )
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <dl className="trn-outline-kv">
                    <div className="trn-outline-kv__row">
                      <dt>Cấp mục</dt>
                      <dd>Chủ đề</dd>
                    </div>
                    <div className="trn-outline-kv__row">
                      <dt>Số chương</dt>
                      <dd>{topicChapters.length}</dd>
                    </div>
                    <div className="trn-outline-kv__row">
                      <dt>Tổng bài học</dt>
                      <dd>{lessonSum}</dd>
                    </div>
                  </dl>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <strong style={{ fontSize: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Các chương ({topicChapters.length})
                    </strong>
                    {topicChapters.length === 0 ? (
                      <p className="t-muted t-small" style={{ margin: 0 }}>
                        Chưa có chương nào. Dùng nút + Chương trên cây bên trái để thêm.
                      </p>
                    ) : (
                      <div className="trn-outline-sublist">
                        {topicChapters.map((ch) => (
                          <div key={ch.id} className="trn-outline-subitem">
                            <button
                              type="button"
                              className="trn-outline-subitem__btn"
                              title={ch.title}
                              onClick={() => selectNode(ch.id)}
                            >
                              {ch.title}
                            </button>
                            <span className="t-muted t-small tabular-nums" style={{ flexShrink: 0 }}>
                              {ch.lessons.length} bài
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            );
          })()}

          {selectedChapter && (() => {
            const parentTopic = topics.find((t) => t.id === selectedChapter.topic_id) || null;
            return (
              <Card
                title={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                    <ChapterSymbol />
                    <span style={{ minWidth: 0, overflowWrap: 'break-word' }}>{selectedChapter.title}</span>
                    {selectedChapter.status === 'ARCHIVED' && <Badge kind="lesson" value="ARCHIVED" />}
                  </span>
                }
                actions={
                  canManage && (
                    <div className="trn-outline-detail-actions">
                      <button
                        type="button"
                        className="trn-outline-act"
                        title="Chỉnh sửa chương"
                        aria-label={`Sửa ${selectedChapter.title}`}
                        onClick={() => openEditChapterModal(selectedChapter)}
                      >
                        <IconEdit size={14} />
                      </button>
                      {selectedChapter.status === 'ARCHIVED' ? (
                        <button
                          type="button"
                          className="trn-outline-act"
                          title="Khôi phục chương"
                          aria-label={`Khôi phục ${selectedChapter.title}`}
                          onClick={() => run(() => teachingApi.updateChapter(selectedChapter.id, { status: 'PUBLISHED' }), 'Đã khôi phục chương')}
                        >
                          <IconRestore size={14} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="trn-outline-act"
                          title="Lưu trữ chương"
                          aria-label={`Lưu trữ ${selectedChapter.title}`}
                          onClick={() =>
                            setConfirm({
                              title: `Lưu trữ chương "${selectedChapter.title}"?`,
                              message: 'Chương và các bài học bên trong sẽ bị ẩn với học viên. Dữ liệu tiến độ được giữ nguyên.',
                              label: 'Lưu trữ',
                              run: () => teachingApi.updateChapter(selectedChapter.id, { status: 'ARCHIVED' }),
                            })
                          }
                        >
                          <IconArchiveBox size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="trn-outline-act trn-outline-act--danger"
                        title="Xóa chương"
                        aria-label={`Xóa ${selectedChapter.title}`}
                        onClick={() =>
                          setConfirm({
                            title: `Xóa chương "${selectedChapter.title}"?`,
                            message: 'Chỉ xóa được khi chương chưa có bài học đã xuất bản hoặc dữ liệu học tập.',
                            label: 'Xóa chương',
                            danger: true,
                            run: () => teachingApi.deleteChapter(selectedChapter.id),
                          })
                        }
                      >
                        <IconTrash size={14} />
                      </button>
                    </div>
                  )
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <dl className="trn-outline-kv">
                    <div className="trn-outline-kv__row">
                      <dt>Cấp mục</dt>
                      <dd>Chương học</dd>
                    </div>
                    {parentTopic && (
                      <div className="trn-outline-kv__row">
                        <dt>Chủ đề</dt>
                        <dd title={parentTopic.title}>{parentTopic.title}</dd>
                      </div>
                    )}
                    <div className="trn-outline-kv__row">
                      <dt>Số bài học</dt>
                      <dd>{selectedChapter.lessons.length}</dd>
                    </div>
                  </dl>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <strong style={{ fontSize: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Danh sách bài học ({selectedChapter.lessons.length})
                    </strong>
                    {selectedChapter.lessons.length === 0 ? (
                      <p className="t-muted t-small" style={{ margin: 0 }}>
                        Chưa có bài học nào. Dùng nút + Bài học trên cây bên trái để thêm.
                      </p>
                    ) : (
                      <div className="trn-outline-sublist">
                        {selectedChapter.lessons.map((l) => (
                          <div key={l.id} className="trn-outline-subitem">
                            <button
                              type="button"
                              className="trn-outline-subitem__btn"
                              title={l.title}
                              onClick={() => selectNode(l.id)}
                            >
                              {l.title}
                            </button>
                            <button
                              type="button"
                              className="trn-outline-act"
                              title="Xem trước bài giảng"
                              aria-label={`Xem bài giảng ${l.title}`}
                              onClick={() => setPreviewLessonId(l.id)}
                            >
                              <IconEye size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            );
          })()}

          {selectedLessonPair && (() => {
            const { chapter, lesson } = selectedLessonPair;
            return (
              <Card
                title={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                    <ContentTypeSymbol kind="lesson" size="sm" />
                    <span style={{ minWidth: 0, overflowWrap: 'break-word' }}>{lesson.title}</span>
                  </span>
                }
                actions={
                  (canEditLessonTitle || canManage) && (
                    <div className="trn-outline-detail-actions">
                      {canEditLessonTitle && (
                        <button
                          type="button"
                          className="trn-outline-act"
                          title="Chỉnh sửa bài học"
                          aria-label={`Sửa ${lesson.title}`}
                          onClick={() => openEditLessonModal(lesson, chapter.title)}
                        >
                          <IconEdit size={14} />
                        </button>
                      )}
                      {canManage && (
                        lesson.publish_status === 'ARCHIVED' ? (
                          <button
                            type="button"
                            className="trn-outline-act"
                            title="Khôi phục bài học"
                            aria-label={`Khôi phục ${lesson.title}`}
                            onClick={() => run(() => teachingApi.restoreLesson(lesson.id), 'Đã khôi phục bài học')}
                          >
                            <IconRestore size={14} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="trn-outline-act"
                            title="Lưu trữ bài học"
                            aria-label={`Lưu trữ ${lesson.title}`}
                            onClick={() =>
                              setConfirm({
                                title: `Lưu trữ bài học "${lesson.title}"?`,
                                message: 'Bài học sẽ bị ẩn khỏi học viên nhưng tiến độ học tập vẫn được giữ lại.',
                                label: 'Lưu trữ',
                                run: () => teachingApi.archiveLesson(lesson.id),
                              })
                            }
                          >
                            <IconArchiveBox size={14} />
                          </button>
                        )
                      )}
                      {canManage && (
                        <button
                          type="button"
                          className="trn-outline-act trn-outline-act--danger"
                          title="Xóa bài học"
                          aria-label={`Xóa ${lesson.title}`}
                          onClick={() =>
                            setConfirm({
                              title: `Xóa bài học "${lesson.title}"?`,
                              message:
                                lesson.published_version > 0
                                  ? 'Bài học đã từng được xuất bản nên không thể xóa — hệ thống sẽ yêu cầu lưu trữ thay thế.'
                                  : 'Bài học chưa xuất bản sẽ bị xóa vĩnh viễn cùng toàn bộ bản nháp.',
                              label: 'Xóa bài',
                              danger: true,
                              run: () => teachingApi.deleteLesson(lesson.id),
                            })
                          }
                        >
                          <IconTrash size={14} />
                        </button>
                      )}
                    </div>
                  )
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <dl className="trn-outline-kv">
                    <div className="trn-outline-kv__row">
                      <dt>Trạng thái</dt>
                      <dd>
                        {lesson.publish_status === 'ARCHIVED' ? (
                          <Badge kind="lesson" value="ARCHIVED" />
                        ) : lesson.has_unpublished_changes ? (
                          <Tone tone="warning">Bản nháp</Tone>
                        ) : (
                          <Badge kind="lesson" value="PUBLISHED" />
                        )}
                      </dd>
                    </div>
                    <div className="trn-outline-kv__row">
                      <dt>Chương</dt>
                      <dd title={chapter.title}>{chapter.title}</dd>
                    </div>
                    <div className="trn-outline-kv__row">
                      <dt>Phiên bản</dt>
                      <dd>v{lesson.published_version || 0}</dd>
                    </div>
                    {lesson.duration_minutes > 0 && (
                      <div className="trn-outline-kv__row">
                        <dt>Thời lượng</dt>
                        <dd>{lesson.duration_minutes} phút</dd>
                      </div>
                    )}
                  </dl>

                  {lesson.description && (
                    <div style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                      Mục tiêu bài học: {lesson.description}
                    </div>
                  )}

                  <div className={`trn-outline-detail-btns${course.capabilities.can_edit_draft ? '' : ' trn-outline-detail-btns--single'}`}>
                    <Btn
                      variant="secondary"
                      icon={<IconEye size={15} />}
                      onClick={() => setPreviewLessonId(lesson.id)}
                    >
                      Xem bài giảng
                    </Btn>
                    {course.capabilities.can_edit_draft && (
                      <Link
                        className="t-btn t-btn--primary"
                        to={`/teaching/lessons/${lesson.id}`}
                      >
                        Soạn bài
                      </Link>
                    )}
                  </div>
                </div>
              </Card>
            );
          })()}
        </aside>
      </div>

      {createModal && (
        <Modal
          title={
            createModal.type === 'topic'
              ? 'Thêm chủ đề mới'
              : createModal.type === 'chapter'
                ? 'Thêm chương mới'
                : 'Thêm bài học mới'
          }
          width={520}
          onClose={() => {
            if (!savingCreate) setCreateModal(null);
          }}
          footer={
            <>
              <Btn variant="ghost" disabled={savingCreate} onClick={() => setCreateModal(null)}>
                Hủy
              </Btn>
              <Btn
                variant="primary"
                type="submit"
                form="outline-create-modal-form"
                loading={savingCreate}
                disabled={
                  createModal.type === 'topic'
                    ? normalizeSubmittedTitle(createTitle).length < 2
                    : !normalizeSubmittedTitle(createTitle)
                }
              >
                {createModal.type === 'topic'
                  ? 'Thêm chủ đề'
                  : createModal.type === 'chapter'
                    ? 'Thêm chương'
                    : 'Thêm bài học'}
              </Btn>
            </>
          }
        >
          <form
            id="outline-create-modal-form"
            onSubmit={submitCreateModal}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            {createModal.type === 'chapter' && createModal.topicTitle && (
              <div className="t-muted" style={{ fontSize: 12 }}>
                Thuộc chủ đề: <strong>{createModal.topicTitle}</strong>
              </div>
            )}
            {createModal.type === 'lesson' && createModal.chapterTitle && (
              <div className="t-muted" style={{ fontSize: 12 }}>
                Thuộc chương: <strong>{createModal.chapterTitle}</strong>
              </div>
            )}
            <Field
              label={
                createModal.type === 'topic'
                  ? 'Tên chủ đề'
                  : createModal.type === 'chapter'
                    ? 'Tên chương'
                    : 'Tên bài học'
              }
              required
            >
              <input
                className="t-input"
                style={COMPACT_INPUT_STYLE}
                value={createTitle}
                maxLength={200}
                autoFocus
                onChange={(e) => setCreateTitle(e.target.value)}
                placeholder={
                  createModal.type === 'topic'
                    ? `Chủ đề ${topics.length + 1}: Nhập tên chủ đề…`
                    : createModal.type === 'chapter'
                      ? `Chương ${outline.length + 1}: Nhập tên chương…`
                      : 'Nhập tên bài học…'
                }
                required
              />
            </Field>
            <Field label="Mô tả ngắn (tùy chọn)">
              <textarea
                className="t-input"
                rows={2}
                value={createDescription}
                onChange={(e) => setCreateDescription(e.target.value)}
                placeholder="Ghi chú ngắn gọn nội dung hoặc mục tiêu…"
              />
            </Field>
          </form>
        </Modal>
      )}

      {editModal && (
        <Modal
          title={
            editModal.type === 'topic'
              ? 'Chỉnh sửa chủ đề'
              : editModal.type === 'chapter'
                ? 'Chỉnh sửa chương'
                : 'Chỉnh sửa bài học'
          }
          width={520}
          onClose={() => {
            if (!savingEdit) setEditModal(null);
          }}
          footer={
            <>
              <Btn variant="ghost" disabled={savingEdit} onClick={() => setEditModal(null)}>
                Hủy
              </Btn>
              <Btn
                variant="primary"
                type="submit"
                form="outline-edit-modal-form"
                loading={savingEdit}
                disabled={
                  editModal.type === 'topic'
                    ? normalizeSubmittedTitle(editTitle).length < 2
                    : !normalizeSubmittedTitle(editTitle)
                }
              >
                Lưu thay đổi
              </Btn>
            </>
          }
        >
          <form
            id="outline-edit-modal-form"
            onSubmit={submitEditModal}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            {editModal.type === 'chapter' && editModal.topicTitle && (
              <div className="t-muted" style={{ fontSize: 12 }}>
                Thuộc chủ đề: <strong>{editModal.topicTitle}</strong>
              </div>
            )}
            {editModal.type === 'lesson' && editModal.chapterTitle && (
              <div className="t-muted" style={{ fontSize: 12 }}>
                Thuộc chương: <strong>{editModal.chapterTitle}</strong>
              </div>
            )}
            <Field
              label={
                editModal.type === 'topic'
                  ? 'Tên chủ đề'
                  : editModal.type === 'chapter'
                    ? 'Tên chương'
                    : 'Tên bài học'
              }
              required
            >
              <input
                className="t-input"
                style={COMPACT_INPUT_STYLE}
                value={editTitle}
                maxLength={200}
                autoFocus
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder={
                  editModal.type === 'topic'
                    ? 'Nhập tên chủ đề…'
                    : editModal.type === 'chapter'
                      ? 'Nhập tên chương…'
                      : 'Nhập tên bài học…'
                }
                required
              />
            </Field>
            <Field label="Mô tả ngắn (tùy chọn)">
              <textarea
                className="t-input"
                rows={2}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                placeholder="Ghi chú ngắn gọn nội dung hoặc mục tiêu…"
              />
            </Field>
          </form>
        </Modal>
      )}

      {previewTarget && (
        <LessonPreviewModal
          lesson={previewTarget.lesson}
          chapterTitle={previewTarget.chapterTitle}
          resources={previewAssetsReq.data?.resources || []}
          wikiPages={previewAssetsReq.data?.wikiPages || []}
          canEditDraft={course.capabilities.can_edit_draft}
          onClose={() => setPreviewLessonId(null)}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.label}
          danger={confirm.danger}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            await confirm.run();
            setConfirm(null);
            toast({ tone: 'success', title: 'Đã cập nhật' });
            onChanged();
          }}
        />
      )}
    </div>
  );
};
