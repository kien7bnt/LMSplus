import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CourseDetail,
  OutlineChapter,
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
  Loading,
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
  minHeight: 30,
  padding: '4px 10px',
  fontSize: 13,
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

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

const LessonContentPreview: React.FC<{
  lessonId: string;
  resources: Resource[];
  wikiPages: WikiPageItem[];
  canEditDraft: boolean;
}> = ({ lessonId, resources, wikiPages, canEditDraft }) => {
  const [viewport, setViewport] = useState<'DESKTOP' | 'MOBILE'>('DESKTOP');
  const req = useAsync(() => teachingApi.lesson(lessonId), [lessonId]);

  const resourceMap = useMemo(() => {
    const m: Record<string, Resource & { available: boolean }> = {};
    resources.forEach((r) => {
      m[r.id] = { ...r, available: r.available !== false };
    });
    return m;
  }, [resources]);

  const lesson = req.data && req.data.id === lessonId ? req.data : null;

  return (
    <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 16 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          marginBottom: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 14 }}>Nội dung bài giảng</strong>
        </div>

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
  );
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

export const CourseOutlineTab: React.FC<{
  course: CourseDetail;
  onChanged: () => void;
  setOutline: (o: OutlineChapter[]) => void;
}> = ({ course, onChanged, setOutline }) => {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const isContentLocked = ['PENDING_APPROVAL', 'DEPRECATED'].includes(course.lifecycle_status || '');
  const canManage = course.capabilities.can_manage && !isContentLocked;
  const collapseStorageKey = `lmsplus_outline_collapse_${course.id}`;

  const [treeQuery, setTreeQuery] = useState('');
  const [reorderMode, setReorderMode] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [dragItem, setDragItem] = useState<DragItem | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [showAddTopic, setShowAddTopic] = useState(false);
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [newLessonTitle, setNewLessonTitle] = useState('');

  const [editingTopic, setEditingTopic] = useState(false);
  const [editingChapter, setEditingChapter] = useState(false);
  const [editingLesson, setEditingLesson] = useState(false);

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

  // Inline detail editor drafts synchronized with selected node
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

  const [topicDraftTitle, setTopicDraftTitle] = useState('');
  const [chapterDraftTitle, setChapterDraftTitle] = useState('');
  const [lessonDraftTitle, setLessonDraftTitle] = useState('');

  useEffect(() => {
    setEditingTopic(false);
    setEditingChapter(false);
    setEditingLesson(false);
  }, [selectedNode?.type, selectedNode?.id]);

  useEffect(() => {
    if (selectedTopic) {
      setTopicDraftTitle(selectedTopic.title);
      setNewChapterTitle(`Chương ${outline.length + 1}: `);
    }
  }, [selectedTopic?.id, selectedTopic?.title]);

  useEffect(() => {
    if (selectedChapter) {
      const ci = outline.findIndex((c) => c.id === selectedChapter.id);
      setChapterDraftTitle(selectedChapter.title);
      setNewLessonTitle(`Bài ${(ci >= 0 ? ci : 0) + 1}.${selectedChapter.lessons.length + 1}: `);
    }
  }, [selectedChapter?.id, selectedChapter?.title]);

  useEffect(() => {
    if (selectedLessonPair) {
      setLessonDraftTitle(selectedLessonPair.lesson.title);
    }
  }, [selectedLessonPair?.lesson.id, selectedLessonPair?.lesson.title]);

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
      const insertAt = position === 'before' ? targetIdx : targetIdx + 1;
      remaining.splice(insertAt, 0, moved);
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
      borderRadius: 'var(--radius-sm)',
      transition: 'opacity 120ms ease',
    };
  };

  const openAddTopicForm = () => {
    if (!showAddTopic) {
      setNewTopicTitle(`Chủ đề ${topics.length + 1}: `);
    }
    setShowAddTopic((v) => !v);
  };

  const addTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = normalizeSubmittedTitle(newTopicTitle);
    if (title.length < 2) return;
    try {
      const created = await masterApi.createTopic(course.id, { title });
      setNewTopicTitle(`Chủ đề ${topics.length + 2}: `);
      setShowAddTopic(false);
      toast({ tone: 'success', title: 'Đã thêm chủ đề mới' });
      treeReq.reload();
      onChanged();
      if (created?.id) selectNode(created.id);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được chủ đề', detail: errMsg(ex) });
    }
  };

  const addChapterInTopic = async (e: React.FormEvent, topicId: string | null) => {
    e.preventDefault();
    const title = normalizeSubmittedTitle(newChapterTitle);
    if (!title) return;
    try {
      await teachingApi.createChapter(course.id, {
        title,
        topic_id: topicId,
      });
      setNewChapterTitle(`Chương ${outline.length + 2}: `);
      if (topicId) setCollapsedTopics((p) => ({ ...p, [topicId]: false }));
      toast({ tone: 'success', title: 'Đã thêm chương mới' });
      treeReq.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thêm được chương', detail: errMsg(ex) });
    }
  };

  const addLessonInChapter = async (e: React.FormEvent, chapterId: string) => {
    e.preventDefault();
    const title = normalizeSubmittedTitle(newLessonTitle);
    if (!title) return;
    const ci = outline.findIndex((c) => c.id === chapterId);
    const ch = ci >= 0 ? outline[ci] : null;
    try {
      await teachingApi.createLesson(chapterId, { title });
      setNewLessonTitle(`Bài ${(ci >= 0 ? ci : 0) + 1}.${(ch?.lessons.length || 0) + 2}: `);
      setCollapsedChapters((p) => ({ ...p, [chapterId]: false }));
      toast({ tone: 'success', title: 'Đã thêm bài học', detail: 'Bạn có thể mở Lesson Studio để soạn nội dung chi tiết.' });
      onChanged();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thêm được bài học', detail: errMsg(err) });
    }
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

  const activeTopics = topics.filter((t) => t.status !== 'ARCHIVED');
  const topicIdSet = new Set(topics.map((t) => t.id));
  const ungroupedChapters = outline.filter((ch) => !ch.topic_id || !topicIdSet.has(ch.topic_id));
  const totalOutlineLessons = outline.reduce((sum, ch) => sum + ch.lessons.length, 0);

  const normalizedQuery = normalizeViText(treeQuery);
  const isFiltering = normalizedQuery.length > 0;

  const matchesText = (txt: string) => !isFiltering || normalizeViText(txt).includes(normalizedQuery);

  // Build visible flat node list for keyboard navigation (↑↓)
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

    return (
      <div key={ch.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div
          draggable={chDraggable}
          onDragStart={(e) => handleDragStart(e, { type: 'chapter', id: ch.id, fromTopicId: groupTopicId })}
          onDragOver={(e) => ch.status !== 'ARCHIVED' && handleDragOver(e, 'chapter', ch.id, true)}
          onDrop={(e) => ch.status !== 'ARCHIVED' && handleDrop(e, 'chapter', ch.id, true)}
          onDragEnd={clearDragState}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            marginLeft: indentUnderTopic ? 20 : 0,
            cursor: chDraggable ? 'grab' : undefined,
            ...getDropRowStyle('chapter', ch.id),
          }}
        >
          {chDraggable && (
            <span
              aria-hidden="true"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                color: 'var(--text-muted)',
                paddingLeft: 2,
                flexShrink: 0,
              }}
            >
              <IconGripVertical size={13} />
            </span>
          )}
          <button
            type="button"
            className={`trn-tree-node${isSelected ? ' is-selected' : ''}`}
            style={{ flex: 1, minWidth: 0, cursor: chDraggable ? 'grab' : undefined }}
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
            <span className="trn-tree-node__label">{ch.title}</span>
            {!reorderMode && <span className="trn-tree-node__meta">{ch.lessons.length}</span>}
          </button>
        </div>

        {!isCollapsed &&
          matchingLessons.map((l) => {
            const isLSel = selectedNode?.type === 'lesson' && selectedNode.id === l.id;
            const lDraggable = canManage && reorderMode && l.publish_status !== 'ARCHIVED' && !savingOrder;
            return (
              <div
                key={l.id}
                draggable={lDraggable}
                onDragStart={(e) => handleDragStart(e, { type: 'lesson', id: l.id, fromChapterId: ch.id })}
                onDragOver={(e) => l.publish_status !== 'ARCHIVED' && handleDragOver(e, 'lesson', l.id, false)}
                onDrop={(e) => l.publish_status !== 'ARCHIVED' && handleDrop(e, 'lesson', l.id, false)}
                onDragEnd={clearDragState}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                  marginLeft: indentUnderTopic ? 48 : 24,
                  cursor: lDraggable ? 'grab' : undefined,
                  ...getDropRowStyle('lesson', l.id),
                }}
              >
                {lDraggable && (
                  <span
                    aria-hidden="true"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      color: 'var(--text-muted)',
                      paddingLeft: 2,
                      flexShrink: 0,
                    }}
                  >
                    <IconGripVertical size={13} />
                  </span>
                )}
                <button
                  type="button"
                  className={`trn-tree-node${isLSel ? ' is-selected' : ''}`}
                  style={{ flex: 1, minWidth: 0, cursor: lDraggable ? 'grab' : undefined }}
                  onClick={() => selectNode(l.id)}
                  onKeyDown={(e) => handleTreeKeyDown(e, { key: l.id, type: 'lesson', id: l.id })}
                  aria-current={isLSel ? 'true' : undefined}
                >
                  <IconFile size={13} />
                  <span className="trn-tree-node__label">{l.title}</span>
                  {!reorderMode && l.has_unpublished_changes && l.publish_status !== 'ARCHIVED' && (
                    <span className="trn-tree-node__meta" style={{ color: 'var(--status-warning)' }}>Nháp</span>
                  )}
                </button>
              </div>
            );
          })}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {course.capabilities.can_manage && isContentLocked && (
        <div className="t-notice">
          {course.lifecycle_status === 'PENDING_APPROVAL'
            ? 'Môn học đang chờ phê duyệt ban hành — không thể thêm, sửa hoặc sắp xếp lại cây nội dung.'
            : 'Phiên bản môn học này đã ngừng áp dụng — chỉ xem.'}
        </div>
      )}

      <div className="trn-master-detail">
        {/* Left Pane: Master Outline Tree */}
        <aside className="trn-master-pane" aria-label="Cây đề cương môn học">
          <div className="trn-master-pane__toolbar">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <strong style={{ fontSize: 14 }}>Cây đề cương</strong>
              <span className="t-muted t-small tabular-nums">
                {topics.length} CĐ · {outline.length} Ch · {totalOutlineLessons} Bài
              </span>
            </div>

            <SearchInput
              value={treeQuery}
              onChange={setTreeQuery}
              placeholder="Tìm chủ đề, chương, bài học..."
              label="Tìm trong cây đề cương"
            />

            <div className="trn-master-pane__controls">
              <div style={{ display: 'inline-flex', gap: 4 }}>
                <Btn small variant="ghost" onClick={expandAll}>Mở hết</Btn>
                <Btn small variant="ghost" onClick={collapseAll}>Gập hết</Btn>
              </div>
              {canManage && (
                <div style={{ display: 'inline-flex', gap: 4 }}>
                  <Btn
                    small
                    variant={reorderMode ? 'primary' : 'secondary'}
                    onClick={() => {
                      setReorderMode((v) => !v);
                      clearDragState();
                    }}
                    title="Bật/tắt kéo thả sắp xếp chủ đề, chương và bài"
                  >
                    <IconSortOrder size={14} /> {reorderMode ? 'Xong' : 'Sắp xếp'}
                  </Btn>
                  <Btn
                    small
                    variant="primary"
                    icon={<IconPlus size={14} />}
                    onClick={openAddTopicForm}
                  >
                    Chủ đề
                  </Btn>
                </div>
              )}
            </div>

            {canManage && reorderMode && (
              <div
                className="t-muted"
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

          {canManage && showAddTopic && (
            <form
              onSubmit={addTopic}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: 10,
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface-subtle)',
              }}
            >
              <input
                className="t-input"
                style={COMPACT_INPUT_STYLE}
                value={newTopicTitle}
                maxLength={180}
                autoFocus
                onChange={(e) => setNewTopicTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setShowAddTopic(false);
                  }
                }}
                placeholder={`Chủ đề ${topics.length + 1}: Nhập tên chủ đề…`}
                aria-label="Tên chủ đề mới"
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <Btn type="button" small variant="ghost" onClick={() => setShowAddTopic(false)}>
                  Hủy
                </Btn>
                <Btn
                  type="submit"
                  small
                  variant="primary"
                  disabled={normalizeSubmittedTitle(newTopicTitle).length < 2}
                >
                  Lưu chủ đề
                </Btn>
              </div>
            </form>
          )}

          <div className="trn-master-pane__scroll" role="tree" aria-label="Cấu trúc đề cương">
            {topics.length === 0 && outline.length === 0 ? (
              <div className="t-muted t-small" style={{ padding: '16px 8px', textAlign: 'center' }}>
                Chưa có chủ đề hoặc chương nào.
              </div>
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
                        draggable={tpDraggable}
                        onDragStart={(e) => handleDragStart(e, { type: 'topic', id: tp.id })}
                        onDragOver={(e) => tp.status !== 'ARCHIVED' && handleDragOver(e, 'topic', tp.id, true)}
                        onDrop={(e) => tp.status !== 'ARCHIVED' && handleDrop(e, 'topic', tp.id, true)}
                        onDragEnd={clearDragState}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 2,
                          cursor: tpDraggable ? 'grab' : undefined,
                          ...getDropRowStyle('topic', tp.id),
                        }}
                      >
                        {tpDraggable && (
                          <span
                            aria-hidden="true"
                            style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)', paddingLeft: 2, flexShrink: 0 }}
                          >
                            <IconGripVertical size={13} />
                          </span>
                        )}
                        <button
                          type="button"
                          className={`trn-tree-node${isSelected ? ' is-selected' : ''}`}
                          style={{ flex: 1, minWidth: 0, cursor: tpDraggable ? 'grab' : undefined }}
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
                          <span className="trn-tree-node__label">{tp.title}</span>
                          {!reorderMode && <span className="trn-tree-node__meta">{topicChapters.length}</span>}
                        </button>
                      </div>

                      {!isCollapsed &&
                        topicChapters.map((ch) =>
                          renderChapterBranch(ch, true, tpMatches, tp.id)
                        )}
                    </div>
                  );
                })}

                {ungroupedChapters.map((ch) =>
                  renderChapterBranch(ch, false, false, null)
                )}
              </>
            )}
          </div>
        </aside>

        {/* Right Pane: In-Place Detail Inspector */}
        <div className="trn-detail-pane">
          {!selectedNode && (
            <Card>
              <EmptyState
                title="Chọn hoặc tạo một Chủ đề / Chương để bắt đầu"
                text="Mọi thao tác sửa tên, thêm chương, thêm bài học và chuyển tới trình soạn Lesson Studio đều nằm gọn ở khung này."
                action={
                  canManage ? (
                    <Btn
                      small
                      variant="primary"
                      icon={<IconPlus size={14} />}
                      onClick={() => {
                        setNewTopicTitle(`Chủ đề ${topics.length + 1}: `);
                        setShowAddTopic(true);
                      }}
                    >
                      Thêm chủ đề đầu tiên
                    </Btn>
                  ) : undefined
                }
              />
            </Card>
          )}

          {selectedTopic && (() => {
            const topicChapters = outline.filter((ch) => ch.topic_id === selectedTopic.id);
            return (
            <Card
              title={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <ContentTypeSymbol kind="department" size="sm" />
                  <span>{selectedTopic.title}</span>
                </span>
              }
              actions={
                canManage && (
                  <div className="t-actions">
                    {!editingTopic && (
                      <Btn
                        small
                        variant="secondary"
                        icon={<IconEdit size={14} />}
                        onClick={() => {
                          setTopicDraftTitle(selectedTopic.title);
                          setEditingTopic(true);
                        }}
                      >
                        Sửa
                      </Btn>
                    )}
                    <Btn
                      small
                      variant="danger"
                      icon={<IconTrash size={14} />}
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
                      Xóa
                    </Btn>
                  </div>
                )
              }
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {canManage && editingTopic && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const title = normalizeSubmittedTitle(topicDraftTitle);
                      if (title.length < 2) return;
                      const ok = await run(
                        () =>
                          masterApi
                            .updateTopic(selectedTopic.id, { title })
                            .then(() => treeReq.reload()),
                        'Đã cập nhật chủ đề'
                      );
                      if (ok) setEditingTopic(false);
                    }}
                    style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}
                  >
                    <input
                      className="t-input"
                      style={{ ...COMPACT_INPUT_STYLE, flex: '1 1 240px' }}
                      value={topicDraftTitle}
                      maxLength={200}
                      autoFocus
                      aria-label="Tên chủ đề"
                      onChange={(e) => setTopicDraftTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setTopicDraftTitle(selectedTopic.title);
                          setEditingTopic(false);
                        }
                      }}
                      required
                    />
                    <Btn
                      type="button"
                      small
                      variant="ghost"
                      onClick={() => {
                        setTopicDraftTitle(selectedTopic.title);
                        setEditingTopic(false);
                      }}
                    >
                      Hủy
                    </Btn>
                    <Btn
                      type="submit"
                      small
                      variant="primary"
                      disabled={normalizeSubmittedTitle(topicDraftTitle).length < 2}
                    >
                      Lưu
                    </Btn>
                  </form>
                )}

                <div
                  style={{
                    borderTop: editingTopic ? '1px solid var(--border-subtle)' : undefined,
                    paddingTop: editingTopic ? 16 : 0,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <strong style={{ fontSize: 14 }}>Các chương thuộc chủ đề này</strong>
                  </div>
                  {canManage && (
                    <form
                      onSubmit={(e) => addChapterInTopic(e, selectedTopic.id)}
                      style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <input
                        className="t-input"
                        style={{ ...COMPACT_INPUT_STYLE, flex: '1 1 240px' }}
                        value={newChapterTitle}
                        onChange={(e) => setNewChapterTitle(e.target.value)}
                        placeholder={`Chương ${outline.length + 1}: Nhập tên chương mới...`}
                        maxLength={200}
                      />
                      <Btn
                        type="submit"
                        small
                        variant="primary"
                        icon={<IconPlus size={14} />}
                        disabled={!normalizeSubmittedTitle(newChapterTitle)}
                      >
                        Thêm chương
                      </Btn>
                    </form>
                  )}
                  {topicChapters.length === 0 ? (
                    <p className="t-muted t-small" style={{ margin: 0 }}>Chưa có chương nào trong chủ đề này.</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {topicChapters.map((ch) => {
                        const chDraggable = canManage && reorderMode && ch.status !== 'ARCHIVED' && !savingOrder;
                        return (
                          <div
                            key={ch.id}
                            draggable={chDraggable}
                            onDragStart={(e) => handleDragStart(e, { type: 'chapter', id: ch.id, fromTopicId: selectedTopic.id })}
                            onDragOver={(e) => ch.status !== 'ARCHIVED' && handleDragOver(e, 'chapter', ch.id, false)}
                            onDrop={(e) => ch.status !== 'ARCHIVED' && handleDrop(e, 'chapter', ch.id, false)}
                            onDragEnd={clearDragState}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                              padding: '10px 12px',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--border-subtle)',
                              background: 'var(--bg-surface-subtle)',
                              cursor: chDraggable ? 'grab' : undefined,
                              ...getDropRowStyle('chapter', ch.id),
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                              {chDraggable && (
                                <span aria-hidden="true" style={{ display: 'inline-flex', color: 'var(--text-muted)', flexShrink: 0 }}>
                                  <IconGripVertical size={14} />
                                </span>
                              )}
                              <button
                                type="button"
                                className="t-course-table__link"
                                style={{ border: 'none', background: 'transparent', padding: 0, cursor: chDraggable ? 'grab' : 'pointer', textAlign: 'left' }}
                                onClick={() => selectNode(ch.id)}
                              >
                                <strong>{ch.title}</strong>
                              </button>
                            </div>
                            <span className="t-muted t-small tabular-nums">{ch.lessons.length} bài học</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </Card>
            );
          })()}

          {selectedChapter && (() => {
            const ci = outline.findIndex((c) => c.id === selectedChapter.id);
            return (
              <Card
                title={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <ChapterSymbol />
                    <span>{selectedChapter.title}</span>
                    {selectedChapter.status === 'ARCHIVED' && <Badge kind="lesson" value="ARCHIVED" />}
                  </span>
                }
                actions={
                  canManage && (
                    <div className="t-actions">
                      {!editingChapter && (
                        <Btn
                          small
                          variant="secondary"
                          icon={<IconEdit size={14} />}
                          onClick={() => {
                            setChapterDraftTitle(selectedChapter.title);
                            setEditingChapter(true);
                          }}
                        >
                          Sửa
                        </Btn>
                      )}
                      {selectedChapter.status === 'ARCHIVED' ? (
                        <Btn
                          small
                          variant="secondary"
                          icon={<IconRestore size={14} />}
                          onClick={() => run(() => teachingApi.updateChapter(selectedChapter.id, { status: 'PUBLISHED' }), 'Đã khôi phục chương')}
                        >
                          Khôi phục
                        </Btn>
                      ) : (
                        <Btn
                          small
                          variant="secondary"
                          icon={<IconArchiveBox size={14} />}
                          onClick={() =>
                            setConfirm({
                              title: 'Lưu trữ chương?',
                              message: 'Chương và các bài học bên trong sẽ bị ẩn với học viên. Dữ liệu tiến độ được giữ nguyên.',
                              label: 'Lưu trữ',
                              run: () => teachingApi.updateChapter(selectedChapter.id, { status: 'ARCHIVED' }),
                            })
                          }
                        >
                          Lưu trữ
                        </Btn>
                      )}
                      <Btn
                        small
                        variant="danger"
                        icon={<IconTrash size={14} />}
                        onClick={() =>
                          setConfirm({
                            title: 'Xóa chương?',
                            message: 'Chỉ xóa được khi chương chưa có bài học đã xuất bản hoặc dữ liệu học tập.',
                            label: 'Xóa chương',
                            danger: true,
                            run: () => teachingApi.deleteChapter(selectedChapter.id),
                          })
                        }
                      >
                        Xóa
                      </Btn>
                    </div>
                  )
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {canManage && editingChapter && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const title = normalizeSubmittedTitle(chapterDraftTitle);
                        if (!title) return;
                        const ok = await run(
                          () => teachingApi.updateChapter(selectedChapter.id, { title }),
                          'Đã đổi tên chương'
                        );
                        if (ok) setEditingChapter(false);
                      }}
                      style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <input
                        className="t-input"
                        style={{ ...COMPACT_INPUT_STYLE, flex: '1 1 240px' }}
                        value={chapterDraftTitle}
                        maxLength={200}
                        autoFocus
                        aria-label="Tên chương"
                        onChange={(e) => setChapterDraftTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setChapterDraftTitle(selectedChapter.title);
                            setEditingChapter(false);
                          }
                        }}
                        required
                      />
                      <Btn
                        type="button"
                        small
                        variant="ghost"
                        onClick={() => {
                          setChapterDraftTitle(selectedChapter.title);
                          setEditingChapter(false);
                        }}
                      >
                        Hủy
                      </Btn>
                      <Btn
                        type="submit"
                        small
                        variant="primary"
                        disabled={!normalizeSubmittedTitle(chapterDraftTitle)}
                      >
                        Lưu
                      </Btn>
                    </form>
                  )}

                  <div
                    style={{
                      borderTop: editingChapter ? '1px solid var(--border-subtle)' : undefined,
                      paddingTop: editingChapter ? 16 : 0,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                      <strong style={{ fontSize: 14 }}>Danh sách bài học ({selectedChapter.lessons.length})</strong>
                    </div>

                    {canManage && selectedChapter.status !== 'ARCHIVED' && (
                      <form
                        onSubmit={(e) => addLessonInChapter(e, selectedChapter.id)}
                        style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}
                      >
                        <input
                          className="t-input"
                          style={{ ...COMPACT_INPUT_STYLE, flex: '1 1 240px' }}
                          value={newLessonTitle}
                          maxLength={200}
                          onChange={(e) => setNewLessonTitle(e.target.value)}
                          placeholder={`Bài ${ci + 1}.${selectedChapter.lessons.length + 1}: Nhập tên bài học mới...`}
                        />
                        <Btn
                          type="submit"
                          small
                          variant="primary"
                          icon={<IconPlus size={14} />}
                          disabled={!normalizeSubmittedTitle(newLessonTitle)}
                        >
                          Thêm bài học
                        </Btn>
                      </form>
                    )}

                    {selectedChapter.lessons.length === 0 ? (
                      <p className="t-muted t-small" style={{ margin: 0 }}>Chưa có bài học nào trong chương này.</p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {selectedChapter.lessons.map((l) => {
                          const lDraggable = canManage && reorderMode && l.publish_status !== 'ARCHIVED' && !savingOrder;
                          return (
                          <div
                            key={l.id}
                            draggable={lDraggable}
                            onDragStart={(e) => handleDragStart(e, { type: 'lesson', id: l.id, fromChapterId: selectedChapter.id })}
                            onDragOver={(e) => l.publish_status !== 'ARCHIVED' && handleDragOver(e, 'lesson', l.id, false)}
                            onDrop={(e) => l.publish_status !== 'ARCHIVED' && handleDrop(e, 'lesson', l.id, false)}
                            onDragEnd={clearDragState}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                              padding: '10px 12px',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--border-subtle)',
                              background: 'var(--bg-surface-subtle)',
                              cursor: lDraggable ? 'grab' : undefined,
                              ...getDropRowStyle('lesson', l.id),
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                              {lDraggable && (
                                <span aria-hidden="true" style={{ display: 'inline-flex', color: 'var(--text-muted)', flexShrink: 0 }}>
                                  <IconGripVertical size={14} />
                                </span>
                              )}
                              <ContentTypeSymbol kind="lesson" size="sm" />
                              <button
                                type="button"
                                className="t-course-table__link"
                                style={{ border: 'none', background: 'transparent', padding: 0, cursor: lDraggable ? 'grab' : 'pointer', textAlign: 'left' }}
                                onClick={() => selectNode(l.id)}
                              >
                                <strong>{l.title}</strong>
                              </button>
                              {l.has_unpublished_changes && l.publish_status !== 'ARCHIVED' && <Tone tone="warning">Nháp</Tone>}
                            </div>
                            <div className="t-actions">
                              <Link className="t-btn t-btn--small t-btn--secondary" to={`/teaching/lessons/${l.id}`}>
                                {course.capabilities.can_edit_draft ? 'Soạn bài' : 'Xem bài'}
                              </Link>
                            </div>
                          </div>
                          );
                        })}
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
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <ContentTypeSymbol kind="lesson" size="sm" />
                    <span>{lesson.title}</span>
                    {lesson.publish_status === 'ARCHIVED' ? (
                      <Badge kind="lesson" value="ARCHIVED" />
                    ) : lesson.has_unpublished_changes ? (
                      <Tone tone="warning">Bản nháp chưa xuất bản</Tone>
                    ) : (
                      <Badge kind="lesson" value="PUBLISHED" />
                    )}
                  </span>
                }
                actions={
                  <div className="t-actions">
                    {course.capabilities.can_edit_draft && (
                      <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/lessons/${lesson.id}`}>
                        Soạn bài
                      </Link>
                    )}
                    {(canManage || course.capabilities.can_edit_draft) && !editingLesson && (
                      <Btn
                        small
                        variant="secondary"
                        icon={<IconEdit size={14} />}
                        onClick={() => {
                          setLessonDraftTitle(lesson.title);
                          setEditingLesson(true);
                        }}
                      >
                        Sửa
                      </Btn>
                    )}
                    {canManage && (
                      lesson.publish_status === 'ARCHIVED' ? (
                        <Btn
                          small
                          variant="secondary"
                          icon={<IconRestore size={14} />}
                          onClick={() => run(() => teachingApi.restoreLesson(lesson.id), 'Đã khôi phục bài học')}
                        >
                          Khôi phục
                        </Btn>
                      ) : (
                        <Btn
                          small
                          variant="secondary"
                          icon={<IconArchiveBox size={14} />}
                          onClick={() =>
                            setConfirm({
                              title: 'Lưu trữ bài học?',
                              message: 'Bài học sẽ bị ẩn khỏi học viên nhưng tiến độ học tập vẫn được giữ lại.',
                              label: 'Lưu trữ',
                              run: () => teachingApi.archiveLesson(lesson.id),
                            })
                          }
                        >
                          Lưu trữ
                        </Btn>
                      )
                    )}
                    {canManage && (
                      <Btn
                        small
                        variant="danger"
                        icon={<IconTrash size={14} />}
                        onClick={() =>
                          setConfirm({
                            title: 'Xóa bài học?',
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
                        Xóa
                      </Btn>
                    )}
                  </div>
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div className="t-muted t-small">
                    Phiên bản đã xuất bản: <strong className="tabular-nums">v{lesson.published_version || 0}</strong>
                  </div>

                  {(canManage || course.capabilities.can_edit_draft) && editingLesson && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const title = normalizeSubmittedTitle(lessonDraftTitle);
                        if (!title) return;
                        const ok = await run(
                          () => teachingApi.updateLesson(lesson.id, { title }),
                          'Đã đổi tên bài học'
                        );
                        if (ok) setEditingLesson(false);
                      }}
                      style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <input
                        className="t-input"
                        style={{ ...COMPACT_INPUT_STYLE, flex: '1 1 240px' }}
                        value={lessonDraftTitle}
                        maxLength={200}
                        autoFocus
                        aria-label="Tên bài học"
                        onChange={(e) => setLessonDraftTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setLessonDraftTitle(lesson.title);
                            setEditingLesson(false);
                          }
                        }}
                        required
                      />
                      <Btn
                        type="button"
                        small
                        variant="ghost"
                        onClick={() => {
                          setLessonDraftTitle(lesson.title);
                          setEditingLesson(false);
                        }}
                      >
                        Hủy
                      </Btn>
                      <Btn
                        type="submit"
                        small
                        variant="primary"
                        disabled={!normalizeSubmittedTitle(lessonDraftTitle)}
                      >
                        Lưu
                      </Btn>
                    </form>
                  )}

                  <LessonContentPreview
                    lessonId={lesson.id}
                    resources={previewAssetsReq.data?.resources || []}
                    wikiPages={previewAssetsReq.data?.wikiPages || []}
                    canEditDraft={course.capabilities.can_edit_draft}
                  />
                </div>
              </Card>
            );
          })()}
        </div>
      </div>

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
