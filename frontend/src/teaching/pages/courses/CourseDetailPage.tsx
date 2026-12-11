import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import { ApiHttpError } from '../../../api/elearningClient';
import {
  CourseDetail,
  CourseStatus,
  ExamScopeType,
  OutlineChapter,
  ScoringPolicy,
  masterApi,
  saveBlob,
  teachingApi,
} from '../../api';
import { Badge, Btn, Card, ConfirmDialog, EmptyState, ErrorState, Field, Loading, Modal, PageHeader, SmartImage, Tone, errMsg, fmtBytes, fmtDate, fmtDateTime, useAsync, useToast, UiSelect } from '../../ui';
import {
  IconArchiveBox,
  IconBookOpen,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconDownload,
  IconExternalLink,
  IconFolderTree,
  IconLayers,
  IconPencil,
  IconPlus,
  IconRestore,
  IconSortOrder,
  IconTrash,
} from '../../components/Icons';
import { CourseFormModal } from './CourseFormModal';
import {
  CourseInfoSubTab,
  CourseLifecycleAndDiffPanel,
  CourseTrainingProfileSection,
} from './CourseTrainingPanels';
import { CourseWikiPanel } from '../shared/WikiPanel';
import { CourseOwnershipPanel } from './CourseOwnershipPanel';
import { BanksPage } from '../banks/BanksPage';

type Section = 'info' | 'content' | 'banks' | 'exam-bank' | 'versions' | 'wiki' | 'classes';
const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: 'info', label: 'Thông tin môn học' },
  { id: 'content', label: 'Đề cương' },
  { id: 'banks', label: 'Ngân hàng học liệu' },
  { id: 'exam-bank', label: 'Kho Đề thi' },
  { id: 'wiki', label: 'Wiki thuật ngữ' },
  { id: 'classes', label: 'Lớp môn học sử dụng' },
  { id: 'versions', label: 'Phiên bản & Ban hành' },
];

function resolveSection(raw: string | null, scope?: string | null): Section {
  if (raw === 'framework' || raw === 'training') return 'info';
  if (raw === 'content') return 'content';
  if (raw === 'exam-bank' || raw === 'exam_bank' || (raw === 'banks' && scope === 'EXAM_BANK')) return 'exam-bank';
  if (raw === 'banks' || raw === 'syllabus' || raw === 'resources') return 'banks';
  if (raw === 'versions') return 'versions';
  if (raw === 'wiki') return 'wiki';
  if (raw === 'classes') return 'classes';
  return 'info';
}

function resolveInfoSubTab(raw: string | null): CourseInfoSubTab {
  if (raw === 'schedule_fee' || raw === 'ownership' || raw === 'prereq' || raw === 'clo' || raw === 'assessment') return raw;
  return 'general';
}

// ------------------------------------------------------------------ Outline editor (minimal tree + toggleable reorder)

const OutlineEditor: React.FC<{ course: CourseDetail; onChanged: () => void; setOutline: (o: OutlineChapter[]) => void }> = ({ course, onChanged, setOutline }) => {
  const toast = useToast();
  const isContentLocked = ['PENDING_APPROVAL', 'DEPRECATED'].includes(course.lifecycle_status || '');
  const canManage = course.capabilities.can_manage && !isContentLocked;
  const [reorderMode, setReorderMode] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [showAddTopic, setShowAddTopic] = useState(false);
  const [addingChapterTopicId, setAddingChapterTopicId] = useState<string | null>(null);
  const [addingLessonChapterId, setAddingLessonChapterId] = useState<string | null>(null);

  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [newTopicCode, setNewTopicCode] = useState('');
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [newLessonTitle, setNewLessonTitle] = useState('');

  const [collapsedTopics, setCollapsedTopics] = useState<Record<string, boolean>>({});
  const [collapsedChapters, setCollapsedChapters] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const [editingLesson, setEditingLesson] = useState<{ id: string; title: string } | null>(null);
  const [editingTopic, setEditingTopic] = useState<{ id: string; code: string; title: string } | null>(null);
  const [drag, setDrag] = useState<{ type: 'chapter' | 'lesson'; id: string; from: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | { title: string; message: string; label: string; danger?: boolean; run: () => Promise<unknown> }>(null);
  const treeReq = useAsync(() => masterApi.getCourseTree(course.id), [course.id]);
  const topics = treeReq.data?.topics || course.topics || [];
  const outline = course.outline;

  const toggleTopicOpen = (key: string) => setCollapsedTopics((p) => ({ ...p, [key]: !p[key] }));
  const toggleChapterOpen = (id: string) => setCollapsedChapters((p) => ({ ...p, [id]: !p[id] }));

  const persist = async (next: OutlineChapter[]) => {
    const prev = outline;
    setOutline(next);
    try {
      const r = await teachingApi.saveOutline(course.id, next.map((c) => ({ id: c.id, lesson_ids: c.lessons.map((l) => l.id) })));
      setOutline(r.outline);
    } catch (e) {
      setOutline(prev);
      toast({ tone: 'error', title: 'Không lưu được thứ tự', detail: errMsg(e) });
    }
  };

  const moveChapter = (from: number, to: number) => {
    if (to < 0 || to >= outline.length) return;
    const next = [...outline];
    const [c] = next.splice(from, 1);
    next.splice(to, 0, c);
    persist(next);
  };

  const moveLesson = (lessonId: string, toChapterId: string, toIndex: number) => {
    const next = outline.map((c) => ({ ...c, lessons: c.lessons.filter((l) => l.id !== lessonId) }));
    const lesson = outline.flatMap((c) => c.lessons).find((l) => l.id === lessonId);
    const target = next.find((c) => c.id === toChapterId);
    if (!lesson || !target) return;
    target.lessons.splice(Math.min(toIndex, target.lessons.length), 0, lesson);
    persist(next);
  };

  const run = async (fn: () => Promise<unknown>, success: string) => {
    try {
      await fn();
      toast({ tone: 'success', title: success });
      onChanged();
    } catch (e) {
      toast({ tone: 'error', title: 'Thao tác không thành công', detail: errMsg(e) });
    }
  };

  const addTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTopicTitle.trim()) return;
    await run(
      () => masterApi.createTopic(course.id, { title: newTopicTitle.trim(), code: newTopicCode.trim() || undefined }),
      'Đã thêm chủ đề bài học'
    );
    setNewTopicTitle('');
    setNewTopicCode('');
    setShowAddTopic(false);
    treeReq.reload();
  };

  const saveTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTopic || editingTopic.title.trim().length < 2) return;
    await run(
      () =>
        masterApi.updateTopic(editingTopic.id, {
          code: editingTopic.code.trim() || undefined,
          title: editingTopic.title.trim(),
        }),
      'Đã cập nhật chủ đề'
    );
    setEditingTopic(null);
    treeReq.reload();
  };

  const addChapterInTopic = async (e: React.FormEvent, topicId: string | null) => {
    e.preventDefault();
    if (!newChapterTitle.trim()) return;
    await run(
      () => teachingApi.createChapter(course.id, { title: newChapterTitle.trim(), topic_id: topicId }),
      'Đã thêm chương'
    );
    setNewChapterTitle('');
    setAddingChapterTopicId(null);
    treeReq.reload();
  };

  const addLessonInChapter = async (e: React.FormEvent, chapterId: string) => {
    e.preventDefault();
    const title = newLessonTitle.trim();
    if (!title) return;
    try {
      await teachingApi.createLesson(chapterId, { title });
      setNewLessonTitle('');
      setAddingLessonChapterId(null);
      toast({ tone: 'success', title: 'Đã thêm bài học', detail: 'Nhấn vào tên bài học để mở trình soạn thảo nội dung.' });
      onChanged();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thêm được bài học', detail: errMsg(err) });
    }
  };

  const topicIdSet = new Set(topics.map((t) => t.id));
  const chapterIndexMap = new Map(outline.map((ch, idx) => [ch.id, idx]));
  const ungroupedChapters = outline.filter((ch) => !ch.topic_id || !topicIdSet.has(ch.topic_id));

  const renderChapterNode = (ch: OutlineChapter, nestedUnderTopic: boolean) => {
    const ci = chapterIndexMap.get(ch.id) ?? 0;
    const isCollapsed = Boolean(collapsedChapters[ch.id]);
    const isSelected = selectedNodeId === ch.id;
    const indentClass = nestedUnderTopic ? 't-tree-indent-1' : '';
    const lessonIndentClass = nestedUnderTopic ? 't-tree-indent-2' : 't-tree-indent-1';

    return (
      <div
        key={ch.id}
        className="t-tree-branch"
        data-dragging={reorderMode && drag?.type === 'chapter' && drag.id === ch.id}
        data-drop={reorderMode && over === ch.id}
        onDragOver={(e) => {
          if (!reorderMode || !drag) return;
          e.preventDefault();
          setOver(ch.id);
        }}
        onDragLeave={() => setOver((o) => (o === ch.id ? null : o))}
        onDrop={(e) => {
          if (!reorderMode || !drag) return;
          e.preventDefault();
          setOver(null);
          if (drag.type === 'chapter') moveChapter(outline.findIndex((c) => c.id === drag.id), ci);
          else moveLesson(drag.id, ch.id, ch.lessons.length);
          setDrag(null);
        }}
      >
        <div
          className={`t-tree-row ${indentClass}${isSelected ? ' is-selected' : ''}${ch.status === 'ARCHIVED' ? ' is-archived' : ''}`}
          onClick={() => setSelectedNodeId(ch.id)}
        >
          <button
            type="button"
            className="t-tree-chevron"
            onClick={(e) => {
              e.stopPropagation();
              toggleChapterOpen(ch.id);
            }}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? `Mở rộng chương ${ch.title}` : `Thu gọn chương ${ch.title}`}
          >
            {isCollapsed ? <IconChevronRight size={15} /> : <IconChevronDown size={15} />}
          </button>

          {canManage && reorderMode && (
            <span
              className="t-drag"
              draggable
              onDragStart={() => setDrag({ type: 'chapter', id: ch.id, from: ch.id })}
              onDragEnd={() => setDrag(null)}
              title="Kéo để sắp xếp chương"
              aria-hidden="true"
            >
              ⠿
            </span>
          )}

          <span className="t-tree-icon t-tree-icon--chapter" aria-hidden="true">
            <IconLayers size={16} />
          </span>

          {editing?.id === ch.id ? (
            <form
              className="t-tree-inline-form"
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => {
                e.preventDefault();
                run(() => teachingApi.updateChapter(ch.id, { title: editing.title }), 'Đã đổi tên chương').then(() => setEditing(null));
              }}
            >
              <input className="t-input" value={editing.title} maxLength={200} autoFocus onChange={(e) => setEditing({ id: ch.id, title: e.target.value })} aria-label="Tên chương" />
              <Btn type="submit" variant="primary" small>Lưu</Btn>
              <Btn type="button" small variant="ghost" onClick={() => setEditing(null)}>Hủy</Btn>
            </form>
          ) : (
            <span className="t-tree-label t-tree-label--chapter">
              Chương {ci + 1}: {ch.title.replace(/^Chương\s+\d+\s*[:.-]\s*/i, '')}
            </span>
          )}

          <div className="t-tree-tags">
            {ch.status === 'ARCHIVED' && <Badge kind="lesson" value="ARCHIVED" />}
            <span className="t-tree-count tabular-nums" title={`${ch.lessons.length} bài học`}>
              {ch.lessons.length} bài học
            </span>
          </div>

          {canManage && editing?.id !== ch.id && (
            <div className="t-tree-actions" onClick={(e) => e.stopPropagation()}>
              {reorderMode ? (
                <>
                  <span className="t-tree-action-spacer" aria-hidden="true" />
                  <span className="t-tree-action-spacer" aria-hidden="true" />
                  <button type="button" className="t-tree-icon-btn" aria-label="Chuyển chương lên" title="Chuyển lên" disabled={ci === 0} onClick={() => moveChapter(ci, ci - 1)}>↑</button>
                  <button type="button" className="t-tree-icon-btn" aria-label="Chuyển chương xuống" title="Chuyển xuống" disabled={ci === outline.length - 1} onClick={() => moveChapter(ci, ci + 1)}>↓</button>
                </>
              ) : (
                <>
                  {ch.status !== 'ARCHIVED' ? (
                    <button
                      type="button"
                      className="t-tree-icon-btn"
                      aria-label={`Thêm bài học vào chương ${ch.title}`}
                      title="Thêm bài học"
                      onClick={() => {
                        setCollapsedChapters((p) => ({ ...p, [ch.id]: false }));
                        setAddingLessonChapterId(ch.id);
                        setNewLessonTitle('');
                      }}
                    >
                      <IconPlus size={15} />
                    </button>
                  ) : (
                    <span className="t-tree-action-spacer" aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    className="t-tree-icon-btn"
                    aria-label={`Đổi tên chương ${ch.title}`}
                    title="Đổi tên chương"
                    onClick={() => setEditing({ id: ch.id, title: ch.title })}
                  >
                    <IconPencil size={15} />
                  </button>
                  {ch.status === 'ARCHIVED' ? (
                    <button
                      type="button"
                      className="t-tree-icon-btn"
                      aria-label={`Khôi phục chương ${ch.title}`}
                      title="Khôi phục chương"
                      onClick={() => run(() => teachingApi.updateChapter(ch.id, { status: 'PUBLISHED' }), 'Đã khôi phục chương')}
                    >
                      <IconRestore size={15} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="t-tree-icon-btn"
                      aria-label={`Lưu trữ chương ${ch.title}`}
                      title="Lưu trữ chương"
                      onClick={() =>
                        setConfirm({
                          title: 'Lưu trữ chương?',
                          message: 'Chương và các bài học bên trong sẽ bị ẩn với học viên. Dữ liệu tiến độ được giữ nguyên và có thể khôi phục.',
                          label: 'Lưu trữ',
                          run: () => teachingApi.updateChapter(ch.id, { status: 'ARCHIVED' }),
                        })
                      }
                    >
                      <IconArchiveBox size={15} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="t-tree-icon-btn t-tree-icon-btn--danger"
                    aria-label={`Xóa chương ${ch.title}`}
                    title="Xóa chương"
                    onClick={() =>
                      setConfirm({
                        title: 'Xóa chương?',
                        message: 'Chỉ xóa được khi chương chưa có bài học nào đã xuất bản hoặc đã có học viên học. Thao tác này không thể hoàn tác.',
                        label: 'Xóa chương',
                        danger: true,
                        run: () => teachingApi.deleteChapter(ch.id),
                      })
                    }
                  >
                    <IconTrash size={15} />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {!isCollapsed && (
          <div className="t-tree-children">
            {ch.lessons.map((l, li) => {
              const isLessonSelected = selectedNodeId === l.id;
              return (
                <div
                  key={l.id}
                  className={`t-tree-row t-tree-row--lesson ${lessonIndentClass}${isLessonSelected ? ' is-selected' : ''}${l.publish_status === 'ARCHIVED' ? ' is-archived' : ''}`}
                  data-dragging={reorderMode && drag?.type === 'lesson' && drag.id === l.id}
                  data-drop={reorderMode && over === l.id}
                  onClick={() => setSelectedNodeId(l.id)}
                  onDragOver={(e) => {
                    if (!reorderMode || drag?.type !== 'lesson') return;
                    e.preventDefault();
                    e.stopPropagation();
                    setOver(l.id);
                  }}
                  onDrop={(e) => {
                    if (!reorderMode || drag?.type !== 'lesson') return;
                    e.preventDefault();
                    e.stopPropagation();
                    setOver(null);
                    moveLesson(drag.id, ch.id, li);
                    setDrag(null);
                  }}
                >
                  {canManage && reorderMode && (
                    <span
                      className="t-drag"
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setDrag({ type: 'lesson', id: l.id, from: ch.id });
                      }}
                      onDragEnd={() => setDrag(null)}
                      title="Kéo để sắp xếp bài học"
                      aria-hidden="true"
                    >
                      ⠿
                    </span>
                  )}

                  <span className="t-tree-icon t-tree-icon--lesson" aria-hidden="true">
                    <IconBookOpen size={15} />
                  </span>

                  {editingLesson?.id === l.id ? (
                    <form
                      className="t-tree-inline-form"
                      onClick={(e) => e.stopPropagation()}
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!editingLesson.title.trim()) return;
                        run(
                          () => teachingApi.updateLesson(l.id, { title: editingLesson.title.trim() }),
                          'Đã đổi tên bài học'
                        ).then(() => setEditingLesson(null));
                      }}
                    >
                      <input
                        className="t-input"
                        value={editingLesson.title}
                        maxLength={200}
                        autoFocus
                        onChange={(e) => setEditingLesson({ id: l.id, title: e.target.value })}
                        aria-label="Tên bài học"
                      />
                      <Btn type="submit" variant="primary" small disabled={!editingLesson.title.trim()}>Lưu</Btn>
                      <Btn type="button" small variant="ghost" onClick={() => setEditingLesson(null)}>Hủy</Btn>
                    </form>
                  ) : (
                    <Link
                      to={`/teaching/lessons/${l.id}`}
                      className="t-tree-label t-tree-label--lesson"
                      onClick={(e) => e.stopPropagation()}
                      title={course.capabilities.can_edit_draft ? 'Nhấn để soạn nội dung bài học' : 'Xem nội dung bài học'}
                    >
                      Bài {ci + 1}.{li + 1}: {l.title.replace(/^Bài\s+\d+(?:\.\d+)?\s*[:.-]\s*/i, '')}
                    </Link>
                  )}

                  <div className="t-tree-tags">
                    {l.publish_status === 'ARCHIVED' && <Badge kind="lesson" value="ARCHIVED" />}
                    {l.has_unpublished_changes && l.publish_status !== 'ARCHIVED' && <Tone tone="warning">Nháp</Tone>}
                    <span className="t-tree-meta tabular-nums">{l.duration_minutes}p</span>
                  </div>

                  {editingLesson?.id !== l.id && (canManage || course.capabilities.can_edit_draft) && (
                    <div className="t-tree-actions" onClick={(e) => e.stopPropagation()}>
                      {reorderMode ? (
                        canManage && (
                          <>
                            <span className="t-tree-action-spacer" aria-hidden="true" />
                            <span className="t-tree-action-spacer" aria-hidden="true" />
                            <button type="button" className="t-tree-icon-btn" aria-label="Chuyển bài lên" title="Chuyển lên" disabled={li === 0} onClick={() => moveLesson(l.id, ch.id, li - 1)}>↑</button>
                            <button type="button" className="t-tree-icon-btn" aria-label="Chuyển bài xuống" title="Chuyển xuống" disabled={li === ch.lessons.length - 1} onClick={() => moveLesson(l.id, ch.id, li + 2)}>↓</button>
                          </>
                        )
                      ) : (
                        <>
                          <span className="t-tree-action-spacer" aria-hidden="true" />
                          {l.publish_status !== 'ARCHIVED' ? (
                            <button
                              type="button"
                              className="t-tree-icon-btn"
                              aria-label={`Đổi tên bài ${l.title}`}
                              title="Đổi tên bài học"
                              onClick={() => setEditingLesson({ id: l.id, title: l.title })}
                            >
                              <IconPencil size={15} />
                            </button>
                          ) : (
                            <span className="t-tree-action-spacer" aria-hidden="true" />
                          )}
                          {canManage && (
                            l.publish_status === 'ARCHIVED' ? (
                              <button
                                type="button"
                                className="t-tree-icon-btn"
                                aria-label={`Khôi phục bài ${l.title}`}
                                title="Khôi phục bài học"
                                onClick={() => run(() => teachingApi.restoreLesson(l.id), 'Đã khôi phục bài học')}
                              >
                                <IconRestore size={15} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="t-tree-icon-btn"
                                aria-label={`Lưu trữ bài ${l.title}`}
                                title="Lưu trữ bài học"
                                onClick={() =>
                                  setConfirm({
                                    title: 'Lưu trữ bài học?',
                                    message: 'Bài học sẽ bị ẩn khỏi học viên nhưng tiến độ học tập vẫn được giữ lại.',
                                    label: 'Lưu trữ',
                                    run: () => teachingApi.archiveLesson(l.id),
                                  })
                                }
                              >
                                <IconArchiveBox size={15} />
                              </button>
                            )
                          )}
                          {canManage && (
                            <button
                              type="button"
                              className="t-tree-icon-btn t-tree-icon-btn--danger"
                              aria-label={`Xóa bài ${l.title}`}
                              title="Xóa bài học"
                              onClick={() =>
                                setConfirm({
                                  title: 'Xóa bài học?',
                                  message: l.published_version > 0
                                    ? 'Bài học đã từng được xuất bản nên không thể xóa — hệ thống sẽ yêu cầu lưu trữ thay thế.'
                                    : 'Bài học chưa xuất bản sẽ bị xóa vĩnh viễn cùng toàn bộ bản nháp.',
                                  label: 'Xóa',
                                  danger: true,
                                  run: () => teachingApi.deleteLesson(l.id),
                                })
                              }
                            >
                              <IconTrash size={15} />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {canManage && addingLessonChapterId === ch.id && (
              <form
                className={`t-tree-add-row ${lessonIndentClass}`}
                onSubmit={(e) => addLessonInChapter(e, ch.id)}
              >
                <input
                  className="t-input"
                  style={{ flex: '1 1 220px' }}
                  value={newLessonTitle}
                  maxLength={200}
                  autoFocus
                  onChange={(e) => setNewLessonTitle(e.target.value)}
                  placeholder="Nhập tên bài học mới…"
                  aria-label={`Tên bài học mới trong chương ${ci + 1}`}
                />
                <Btn type="submit" variant="primary" small disabled={!newLessonTitle.trim()}>Thêm</Btn>
                <Btn type="button" small variant="ghost" onClick={() => setAddingLessonChapterId(null)}>Hủy</Btn>
              </form>
            )}
          </div>
        )}
      </div>
    );
  };

  const totalOutlineLessons = outline.reduce((sum, ch) => sum + ch.lessons.length, 0);

  return (
    <Card
      title={
        <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <span>Đề cương môn học</span>
          <span className="t-sub tabular-nums" style={{ margin: 0, fontWeight: 500, fontSize: 13 }}>
            {topics.length} chủ đề · {outline.length} chương · {totalOutlineLessons} bài
          </span>
        </span>
      }
      actions={
        <div className="t-actions">
          <Link
            to={`/teaching/courses/${course.id}/studio`}
            className="t-btn t-btn--small t-btn--secondary"
          >
            Mở Lesson Studio
          </Link>
          {canManage ? (
            <>
              <Btn
                small
                variant={reorderMode ? 'primary' : 'secondary'}
                onClick={() => {
                  setReorderMode((prev) => !prev);
                  setDrag(null);
                  setOver(null);
                }}
              >
                <IconSortOrder size={15} /> {reorderMode ? 'Xong sắp xếp' : 'Sắp xếp thứ tự'}
              </Btn>
              {!reorderMode && (
                <Btn
                  small
                  variant="primary"
                  onClick={() => {
                    setShowAddTopic((prev) => !prev);
                    setAddingChapterTopicId(null);
                  }}
                 icon={<IconPlus size={14} />}>
                  Thêm chủ đề
                </Btn>
              )}
            </>
          ) : (
            <Tone tone="neutral">Chỉ xem</Tone>
          )}
        </div>
      }
    >
      {course.capabilities.can_manage && isContentLocked && (
        <div className="t-notice" style={{ marginBottom: 16 }}>
          {course.lifecycle_status === 'PENDING_APPROVAL'
            ? 'Môn học đang chờ phê duyệt ban hành — không thể thêm, sửa hoặc sắp xếp lại cây nội dung.'
            : 'Phiên bản môn học này đã ngừng áp dụng — chỉ xem.'}
        </div>
      )}
      {reorderMode && (
        <div className="t-notice" style={{ marginBottom: 16 }}>
          Đang ở chế độ <strong>Sắp xếp thứ tự</strong>: kéo biểu tượng <strong>⠿</strong> hoặc bấm nút <strong>↑ / ↓</strong> để di chuyển chương và bài học. Nhấn <strong>Xong sắp xếp</strong> khi hoàn tất.
        </div>
      )}

      {canManage && showAddTopic && (
        <form onSubmit={addTopic} className="t-tree-add-bar">
          <input
            className="t-input"
            style={{ width: 140 }}
            value={newTopicCode}
            maxLength={40}
            onChange={(e) => setNewTopicCode(e.target.value)}
            placeholder="Mã chủ đề…"
            aria-label="Mã chủ đề mới"
          />
          <input
            className="t-input"
            style={{ flex: '1 1 240px' }}
            value={newTopicTitle}
            maxLength={180}
            autoFocus
            onChange={(e) => setNewTopicTitle(e.target.value)}
            placeholder="Tên chủ đề mới (VD: Đại số tuyến tính)…"
            aria-label="Tên chủ đề mới"
          />
          <Btn type="submit" variant="primary" small disabled={!newTopicTitle.trim()}>Lưu chủ đề</Btn>
          <Btn type="button" small variant="ghost" onClick={() => setShowAddTopic(false)}>Hủy</Btn>
        </form>
      )}

      {topics.length === 0 && outline.length === 0 && addingChapterTopicId !== '__ungrouped__' && (
        <EmptyState title="Chưa có nội dung đề cương" text="Bấm + Thêm chủ đề hoặc + Thêm chương để xây dựng cây đề cương môn học." />
      )}

      <div className="t-tree-panel">
        {topics.map((tp) => {
          const topicChapters = outline.filter((ch) => ch.topic_id === tp.id);
          const lessonsTotal = topicChapters.reduce((sum, ch) => sum + ch.lessons.length, 0);
          const isCollapsed = Boolean(collapsedTopics[tp.id]);
          const isSelected = selectedNodeId === tp.id;

          return (
            <div key={tp.id} className="t-tree-branch">
              <div
                className={`t-tree-row t-tree-row--topic${isSelected ? ' is-selected' : ''}`}
                onClick={() => setSelectedNodeId(tp.id)}
              >
                <button
                  type="button"
                  className="t-tree-chevron"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleTopicOpen(tp.id);
                  }}
                  aria-expanded={!isCollapsed}
                  aria-label={isCollapsed ? `Mở rộng chủ đề ${tp.title}` : `Thu gọn chủ đề ${tp.title}`}
                >
                  {isCollapsed ? <IconChevronRight size={15} /> : <IconChevronDown size={15} />}
                </button>
                <span className="t-tree-icon t-tree-icon--topic" aria-hidden="true">
                  <IconFolderTree size={16} />
                </span>

                {editingTopic?.id === tp.id ? (
                  <form className="t-tree-inline-form" onClick={(e) => e.stopPropagation()} onSubmit={saveTopic}>
                    <input
                      className="t-input"
                      style={{ width: 110 }}
                      value={editingTopic.code}
                      maxLength={40}
                      onChange={(e) => setEditingTopic({ ...editingTopic, code: e.target.value })}
                      placeholder="Mã…"
                      aria-label="Sửa mã chủ đề"
                    />
                    <input
                      className="t-input"
                      value={editingTopic.title}
                      maxLength={200}
                      autoFocus
                      onChange={(e) => setEditingTopic({ ...editingTopic, title: e.target.value })}
                      placeholder="Tên chủ đề…"
                      aria-label="Sửa tên chủ đề"
                    />
                    <Btn type="submit" small variant="primary" disabled={editingTopic.title.trim().length < 2}>Lưu</Btn>
                    <Btn type="button" small variant="ghost" onClick={() => setEditingTopic(null)}>Hủy</Btn>
                  </form>
                ) : (
                  <span className="t-tree-label t-tree-label--topic">
                    {tp.code ? `${tp.code}: ` : ''}{tp.title}
                  </span>
                )}

                <div className="t-tree-tags">
                  <span className="t-tree-count tabular-nums" title={`${topicChapters.length} chương · ${lessonsTotal} bài học`}>
                    {topicChapters.length} chương
                  </span>
                </div>

                {canManage && !reorderMode && editingTopic?.id !== tp.id && (
                  <div className="t-tree-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="t-tree-icon-btn"
                      aria-label={`Thêm chương vào chủ đề ${tp.title}`}
                      title="Thêm chương vào chủ đề"
                      onClick={() => {
                        setCollapsedTopics((p) => ({ ...p, [tp.id]: false }));
                        setAddingChapterTopicId(tp.id);
                        setNewChapterTitle('');
                      }}
                    >
                      <IconPlus size={15} />
                    </button>
                    <button
                      type="button"
                      className="t-tree-icon-btn"
                      aria-label={`Sửa chủ đề ${tp.title}`}
                      title="Sửa chủ đề"
                      onClick={() => setEditingTopic({ id: tp.id, code: tp.code, title: tp.title })}
                    >
                      <IconPencil size={15} />
                    </button>
                    <span className="t-tree-action-spacer" aria-hidden="true" />
                    <button
                      type="button"
                      className="t-tree-icon-btn t-tree-icon-btn--danger"
                      aria-label={`Xóa chủ đề ${tp.title}`}
                      title="Xóa chủ đề"
                      onClick={() =>
                        setConfirm({
                          title: `Xóa chủ đề "${tp.title}"?`,
                          message: 'Chủ đề sẽ bị xóa; các chương gắn với chủ đề này sẽ chuyển về danh sách chương chung.',
                          label: 'Xóa chủ đề',
                          danger: true,
                          run: async () => {
                            await masterApi.deleteTopic(tp.id);
                            treeReq.reload();
                          },
                        })
                      }
                    >
                      <IconTrash size={15} />
                    </button>
                  </div>
                )}
              </div>

              {!isCollapsed && (
                <div className="t-tree-children">
                  {topicChapters.map((ch) => renderChapterNode(ch, true))}
                  {canManage && addingChapterTopicId === tp.id && (
                    <form className="t-tree-add-row t-tree-indent-1" onSubmit={(e) => addChapterInTopic(e, tp.id)}>
                      <input
                        className="t-input"
                        style={{ flex: '1 1 240px' }}
                        value={newChapterTitle}
                        maxLength={200}
                        autoFocus
                        onChange={(e) => setNewChapterTitle(e.target.value)}
                        placeholder={`Nhập tên chương mới trong "${tp.title}"…`}
                        aria-label={`Tên chương mới trong chủ đề ${tp.title}`}
                      />
                      <Btn type="submit" variant="primary" small disabled={!newChapterTitle.trim()}>Thêm</Btn>
                      <Btn type="button" small variant="ghost" onClick={() => setAddingChapterTopicId(null)}>Hủy</Btn>
                    </form>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {ungroupedChapters.map((ch) => renderChapterNode(ch, false))}

        {canManage && addingChapterTopicId === '__ungrouped__' && (
          <form className="t-tree-add-row" onSubmit={(e) => addChapterInTopic(e, null)}>
            <input
              className="t-input"
              style={{ flex: '1 1 240px' }}
              value={newChapterTitle}
              maxLength={200}
              autoFocus
              onChange={(e) => setNewChapterTitle(e.target.value)}
              placeholder="Nhập tên chương mới…"
              aria-label="Tên chương mới"
            />
            <Btn type="submit" variant="primary" small disabled={!newChapterTitle.trim()}>Thêm</Btn>
            <Btn type="button" small variant="ghost" onClick={() => setAddingChapterTopicId(null)}>Hủy</Btn>
          </form>
        )}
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
    </Card>
  );
};

// ------------------------------------------------------------------ Resources

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('Không đọc được tệp.'));
    r.readAsDataURL(file);
  });

const ResourcesSection: React.FC<{ courseId: string }> = ({ courseId }) => {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => teachingApi.resources(courseId), [courseId]);
  const [adding, setAdding] = useState<null | 'LINK' | 'FILE'>(null);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<string | null>(null);

  const submit = async () => {
    setFormError(null);
    if (!title.trim()) return setFormError('Vui lòng nhập tên tài liệu.');
    if (adding === 'FILE' && !file) return setFormError('Vui lòng chọn tệp.');
    if (file && file.size > 10 * 1024 * 1024) return setFormError('Tệp vượt quá 10 MB.');
    setBusy(true);
    try {
      if (adding === 'LINK') await teachingApi.addResource(courseId, { title, resource_type: 'LINK', url });
      else await teachingApi.addResource(courseId, { title, resource_type: 'FILE', file_name: file!.name, data_base64: await toBase64(file!) });
      toast({ tone: 'success', title: 'Đã thêm tài liệu' });
      setAdding(null);
      setTitle('');
      setUrl('');
      setFile(null);
      reload();
    } catch (e) {
      setFormError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Tài liệu học tập"
      padded={false}
      actions={
        data?.can_edit && (
          <>
            <Btn small onClick={() => setAdding('LINK')} icon={<IconPlus size={14} />}>Liên kết</Btn>
            <Btn small variant="primary" onClick={() => setAdding('FILE')} icon={<IconPlus size={14} />}>Tải tệp lên</Btn>
          </>
        )
      }
    >
      <p className="t-sub" style={{ padding: '0 24px', margin: '0 0 12px' }}>
        Tài liệu dùng chung cho khóa học; chèn vào bài học bằng khối "Tài liệu". Tệp tối đa 10 MB (PDF, Word, PowerPoint, Excel, ảnh, ZIP, TXT).
      </p>
      {loading && !data && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && data.items.length === 0 && <EmptyState title="Chưa có tài liệu" />}
      {data && data.items.length > 0 && (
        <div className="t-table-wrap">
          <table className="t-table">
            <thead>
              <tr>
                <th>Tài liệu</th>
                <th>Loại</th>
                <th>Người thêm</th>
                <th>Ngày thêm</th>
                <th className="actions">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.title}</strong>
                    <span className="t-sub">{r.file_name || r.url}</span>
                  </td>
                  <td>
                    {r.resource_type === 'VIDEO'
                      ? `Video tải lên · ${fmtBytes(r.file_size_bytes)}`
                      : r.resource_type === 'PDF'
                      ? `Tài liệu PDF · ${fmtBytes(r.file_size_bytes)}`
                      : r.resource_type === 'FILE'
                      ? `Tệp ${fmtBytes(r.file_size_bytes)}`
                      : 'Liên kết'}
                  </td>
                  <td><span className="t-nowrap">{r.created_by_name || '—'}</span></td>
                  <td className="tabular-nums t-nowrap">{fmtDate(r.created_at)}</td>
                  <td className="t-actions-col">
                    <div className="t-course-row-actions">
                      <button
                        type="button"
                        className="t-icon-action"
                        onClick={async () => {
                          try {
                            saveBlob(await teachingApi.downloadResource(r.id));
                          } catch (e) {
                            toast({ tone: 'error', title: 'Không tải được tài liệu', detail: errMsg(e) });
                          }
                        }}
                        aria-label={r.resource_type === 'LINK' ? `Mở liên kết ${r.title}` : `Tải xuống ${r.title}`}
                        title={r.resource_type === 'LINK' ? 'Mở liên kết' : 'Tải xuống tài liệu'}
                      >
                        {r.resource_type === 'LINK' ? <IconExternalLink size={15} /> : <IconDownload size={15} />}
                      </button>
                      {data.can_edit && (
                        <button
                          type="button"
                          className="t-icon-action t-icon-action--danger"
                          aria-label={`Gỡ ${r.title}`}
                          title="Gỡ tài liệu"
                          onClick={() => setToDelete(r.id)}
                        >
                          <IconTrash size={15} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && (
        <Modal
          title={adding === 'LINK' ? 'Thêm liên kết tài liệu' : 'Tải tệp tài liệu lên'}
          onClose={() => setAdding(null)}
          width={520}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setAdding(null)}>Hủy</Btn>
              <Btn variant="primary" onClick={submit} loading={busy}>Thêm tài liệu</Btn>
            </>
          }
        >
          <Field label="Tên tài liệu" required>
            <input className="t-input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          {adding === 'LINK' ? (
            <Field label="Đường dẫn" required>
              <input className="t-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
            </Field>
          ) : (
            <Field label="Chọn tệp" required hint={file ? `${file.name} · ${fmtBytes(file.size)}` : undefined}>
              <input
                className="t-input"
                type="file"
                accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.zip,.png,.jpg,.jpeg"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setFile(f);
                  if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ''));
                }}
              />
            </Field>
          )}
          {formError && <p className="t-field__error" role="alert">{formError}</p>}
        </Modal>
      )}
      {toDelete && (
        <ConfirmDialog
          title="Gỡ tài liệu?"
          message="Tài liệu sẽ không còn tải được từ bài học. Lịch sử vẫn được lưu."
          confirmLabel="Gỡ tài liệu"
          danger
          onCancel={() => setToDelete(null)}
          onConfirm={async () => {
            await teachingApi.deleteResource(toDelete);
            setToDelete(null);
            toast({ tone: 'success', title: 'Đã gỡ tài liệu' });
            reload();
          }}
        />
      )}
    </Card>
  );
};

// ------------------------------------------------------------------ Snapshot Versions (Immutable Release)

const VersionsSection: React.FC<{ course: CourseDetail; onCourseChanged: () => void }> = ({ course, onCourseChanged }) => {
  const toast = useToast();
  const canManage = course.capabilities.can_manage;
  const req = useAsync(() => masterApi.listCourseVersions(course.id), [course.id]);
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [cloneTarget, setCloneTarget] = useState<{ id: string; label: string } | null>(null);

  const publish = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishing(true);
    try {
      const created = await masterApi.publishCourseVersion(course.id, {
        version_label: label.trim() || undefined,
        changelog_note: note.trim() || undefined,
      });
      setLabel('');
      setNote('');
      toast({
        tone: 'success',
        title: `Đã xuất bản Snapshot ${created.version_label}`,
        detail: 'Các lớp đang hoạt động vẫn giữ nguyên bản ghim cũ cho tới khi chủ động nâng cấp.',
      });
      req.reload();
      onCourseChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không xuất bản được phiên bản', detail: errMsg(ex) });
    } finally {
      setPublishing(false);
    }
  };

  if (req.loading) return <Loading rows={4} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  const items = req.data.items;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <CourseLifecycleAndDiffPanel course={course} onChanged={() => { req.reload(); onCourseChanged(); }} />
      <div className="m-semantic-notice" data-tone={req.data.has_unpublished_snapshot_changes ? 'warning' : 'info'}>
        <div>
          <strong>Quy tắc phiên bản Snapshot bất biến:</strong> Mọi lớp học đang mở được ghim vào một bản Snapshot cụ thể. Khi bạn chỉnh sửa bài giảng ở bản nháp hiện tại, lớp đang chạy <strong>không bị tự động thay đổi</strong>; học viên chỉ nhận phiên bản mới cho các lớp mở sau hoặc khi được nâng cấp có kiểm soát.
          {req.data.has_unpublished_snapshot_changes && (
            <span style={{ display: 'block', marginTop: 6, fontWeight: 600 }}>
              Lưu ý: Khóa học hiện có thay đổi mới chưa đóng gói thành bản Snapshot.
            </span>
          )}
        </div>
      </div>

      {canManage && (
        <Card title="Xuất bản Snapshot mới từ cấu trúc hiện tại">
          <form onSubmit={publish} className="t-form-grid">
            <Field label="Nhãn phiên bản (tùy chọn)" hint="Nếu để trống, hệ thống tự đặt vN theo thứ tự">
              <input className="t-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="VD: v2.0 — Học kỳ Spring 2027" />
            </Field>
            <Field label="Ghi chú thay đổi (Changelog)">
              <input className="t-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Mô tả nội dung cập nhật..." />
            </Field>
            <div style={{ gridColumn: '1 / -1' }}>
              <Btn type="submit" variant="primary" loading={publishing}>
                Đóng gói & Xuất bản Snapshot mới
              </Btn>
            </div>
          </form>
        </Card>
      )}

      <Card title="Lịch sử Snapshot đã xuất bản" padded={false}>
        {items.length === 0 ? (
          <EmptyState title="Chưa có bản Snapshot nào" text="Hãy xuất bản phiên bản Snapshot đầu tiên (v1) để các lớp học có thể ghim nội dung ổn định." />
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Phiên bản</th>
                  <th>Ghi chú thay đổi</th>
                  <th>Ngày xuất bản</th>
                  <th>Người xuất bản</th>
                  <th className="num">Số lớp đang ghim</th>
                  {canManage && <th className="actions">Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <strong className="tabular-nums">{v.version_label}</strong>
                      <span className="t-sub tabular-nums">#{v.version_number}</span>
                    </td>
                    <td>{v.changelog_note || <span className="t-sub">Không có ghi chú</span>}</td>
                    <td className="tabular-nums">{fmtDateTime(v.published_at)}</td>
                    <td>{v.published_by_name || '—'}</td>
                    <td className="num tabular-nums">{v.classes_using?.length ?? 0}</td>
                    {canManage && (
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <button
                            type="button"
                            className="t-icon-action"
                            onClick={() => setCloneTarget({ id: v.id, label: v.version_label })}
                            aria-label={`Khôi phục phiên bản ${v.version_label} về bản nháp`}
                            title="Khôi phục về bản nháp"
                          >
                            <IconRestore size={15} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {cloneTarget && (
        <ConfirmDialog
          title={`Khôi phục Snapshot ${cloneTarget.label} về bản nháp?`}
          message="Hệ thống sẽ đồng bộ cấu trúc bài học nháp hiện tại theo đúng ảnh chụp của phiên bản này (không làm thay đổi các lớp đang chạy)."
          confirmLabel="Khôi phục bản nháp"
          onCancel={() => setCloneTarget(null)}
          onConfirm={async () => {
            try {
              const r = await masterApi.cloneVersionToDraft(course.id, cloneTarget.id);
              toast({
                tone: 'success',
                title: `Đã khôi phục bản nháp từ ${cloneTarget.label}`,
                detail: `${r.restored_lessons} bài học đã được nạp lại.`,
              });
              setCloneTarget(null);
              req.reload();
              onCourseChanged();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không thể khôi phục bản nháp', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </div>
  );
};

function formatUnofficialCoursePublishError(ex: unknown): string {
  if (ex instanceof ApiHttpError && ex.code === 'COURSE_HAS_UNOFFICIAL_ASSETS') {
    const items = Array.isArray(ex.detail?.unofficial_assets)
      ? (ex.detail.unofficial_assets as Array<{ kind?: string; title?: string; workflow_status?: string }>)
      : [];
    if (items.length > 0) {
      const sample = items.slice(0, 4).map((x) => `${x.title || x.kind} (${x.workflow_status || 'DRAFT'})`).join(', ');
      return `${ex.message} Học liệu chưa chính thức: ${sample}${items.length > 4 ? ` và ${items.length - 4} mục khác` : ''}.`;
    }
  }
  return errMsg(ex);
}

const CourseExamTemplatesCard: React.FC<{ course: CourseDetail; canManage: boolean }> = ({ course, canManage }) => {
  const toast = useToast();
  const tplReq = useAsync(() => masterApi.listCourseExamTemplates(course.id), [course.id]);
  const psReq = useAsync(() => masterApi.listPaperSets({ course_id: course.id }), [course.id]);
  const bpReq = useAsync(() => masterApi.listExamBlueprints(course.id), [course.id]);

  const [openCreate, setOpenCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [scopeType, setScopeType] = useState<ExamScopeType>('COURSE');
  const [chapterId, setChapterId] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [paperSetId, setPaperSetId] = useState('');
  const [blueprintId, setBlueprintId] = useState('');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(45);
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [passScorePct, setPassScorePct] = useState(50);
  const [scoringPolicy, setScoringPolicy] = useState<ScoringPolicy>('HIGHEST');
  const [busy, setBusy] = useState(false);

  const chapters = course.outline || [];
  const lessons = chapters.flatMap((ch) => ch.lessons.map((l) => ({ ...l, chapterTitle: ch.title })));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || (!paperSetId && !blueprintId)) {
      toast({ tone: 'error', title: 'Thiếu thông tin', detail: 'Vui lòng nhập tên mẫu và chọn Bộ đề kiểm tra hoặc Ma trận đề.' });
      return;
    }
    setBusy(true);
    try {
      await masterApi.createCourseExamTemplate(course.id, {
        title: title.trim(),
        bank_scope: 'EXAM_BANK',
        scope_type: scopeType,
        chapter_id: scopeType === 'CHAPTER' ? chapterId || null : null,
        lesson_id: scopeType === 'LESSON' ? lessonId || null : null,
        paper_set_id: paperSetId || null,
        blueprint_id: !paperSetId ? blueprintId || null : null,
        time_limit_minutes: Number(timeLimitMinutes) || 45,
        max_attempts: Number(maxAttempts) || 1,
        pass_score_pct: Number(passScorePct) || 50,
        scoring_policy: scoringPolicy,
      });
      toast({ tone: 'success', title: 'Đã thêm mẫu bài kiểm tra chuẩn vào môn học' });
      setOpenCreate(false);
      setTitle('');
      setPaperSetId('');
      setBlueprintId('');
      tplReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được mẫu kiểm tra', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Mẫu bài kiểm tra & Bộ đề chuẩn cấp Môn học (Kế thừa tự động sang Lớp môn)"
      actions={
        canManage && (
          <Btn small variant="primary" onClick={() => setOpenCreate(true)} icon={<IconPlus size={14} />}>
            Thêm mẫu bài kiểm tra
          </Btn>
        )
      }
    >
      {tplReq.loading && <Loading rows={3} />}
      {tplReq.error && <ErrorState error={tplReq.error} onRetry={tplReq.reload} />}
      {tplReq.data && tplReq.data.items.length === 0 && (
        <EmptyState
          title="Chưa có mẫu bài kiểm tra chuẩn cho môn học"
          text="Gắn Bộ đề kiểm tra hoặc Ma trận đề chuẩn vào môn học để khi mở Lớp môn mới hệ thống tự động kế thừa ở trạng thái Bản nháp."
        />
      )}
      {tplReq.data && tplReq.data.items.length > 0 && (
        <div className="t-table-wrap">
          <table className="t-table">
            <thead>
              <tr>
                <th>Mẫu bài kiểm tra</th>
                <th>Phạm vi</th>
                <th>Bộ đề / Ma trận nguồn</th>
                <th className="num">Cấu hình</th>
                <th className="actions">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {tplReq.data.items.map((tpl) => (
                <tr key={tpl.id}>
                  <td>
                    <strong>{tpl.title}</strong>
                    {tpl.lesson_title && <div className="t-small t-muted">Bài: {tpl.lesson_title}</div>}
                    {!tpl.lesson_title && tpl.chapter_title && <div className="t-small t-muted">Chương: {tpl.chapter_title}</div>}
                  </td>
                  <td><Tone tone="info">{tpl.scope_type}</Tone></td>
                  <td>
                    {tpl.paper_set_id ? (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span>Bộ đề: <strong>{tpl.paper_set_title || tpl.paper_set_code}</strong></span>
                        {tpl.paper_set_status && <Badge kind="assetWorkflow" value={tpl.paper_set_status} />}
                      </div>
                    ) : tpl.blueprint_id ? (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span>Ma trận: <strong>{tpl.blueprint_title || tpl.blueprint_code}</strong></span>
                        {tpl.blueprint_status && <Badge kind="assetWorkflow" value={tpl.blueprint_status} />}
                      </div>
                    ) : (
                      <span className="t-small tabular-nums">{tpl.question_ids?.length || 0} câu hỏi chọn tay</span>
                    )}
                  </td>
                  <td className="num tabular-nums t-nowrap">
                    {tpl.time_limit_minutes} phút · {tpl.max_attempts} lượt · Đạt ≥ {tpl.pass_score_pct}%
                  </td>
                  <td className="t-actions-col">
                    <div className="t-course-row-actions">
                      {canManage ? (
                        <button
                          type="button"
                          className="t-icon-action t-icon-action--danger"
                          onClick={async () => {
                            try {
                              await masterApi.deleteCourseExamTemplate(course.id, tpl.id);
                              toast({ tone: 'info', title: 'Đã xóa mẫu bài kiểm tra' });
                              tplReq.reload();
                            } catch (ex) {
                              toast({ tone: 'error', title: 'Không xóa được mẫu', detail: errMsg(ex) });
                            }
                          }}
                          aria-label={`Xóa mẫu bài kiểm tra ${tpl.title}`}
                          title="Xóa mẫu bài kiểm tra"
                        >
                          <IconTrash size={15} />
                        </button>
                      ) : (
                        <span className="t-sub">—</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {openCreate && (
        <Modal
          title="Thêm mẫu bài kiểm tra chuẩn cho môn học"
          onClose={() => setOpenCreate(false)}
          width={680}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setOpenCreate(false)} disabled={busy}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="course-exam-tpl-form" loading={busy}>Lưu mẫu kiểm tra</Btn>
            </>
          }
        >
          <form id="course-exam-tpl-form" className="t-form-grid" onSubmit={handleCreate}>
            <Field label="Tên mẫu bài kiểm tra" required wide>
              <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Kiểm tra Giữa kỳ chuẩn" required />
            </Field>
            <Field label="Phạm vi áp dụng">
              <UiSelect className="t-input" value={scopeType} onChange={(e) => setScopeType(e.target.value as ExamScopeType)}>
                <option value="COURSE">Toàn môn học</option>
                <option value="CHAPTER">Theo chương</option>
                <option value="LESSON">Theo bài học</option>
              </UiSelect>
            </Field>
            <Field label="Cách tính điểm">
              <UiSelect className="t-input" value={scoringPolicy} onChange={(e) => setScoringPolicy(e.target.value as ScoringPolicy)}>
                <option value="HIGHEST">Điểm cao nhất</option>
                <option value="LATEST">Lần làm gần nhất</option>
                <option value="AVERAGE">Điểm trung bình</option>
              </UiSelect>
            </Field>
            {scopeType === 'CHAPTER' && (
              <Field label="Chọn chương" wide>
                <UiSelect className="t-input" value={chapterId} onChange={(e) => setChapterId(e.target.value)}>
                  <option value="">— Chọn chương —</option>
                  {chapters.map((ch) => (
                    <option key={ch.id} value={ch.id}>{ch.title}</option>
                  ))}
                </UiSelect>
              </Field>
            )}
            {scopeType === 'LESSON' && (
              <Field label="Chọn bài học" wide>
                <UiSelect className="t-input" value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
                  <option value="">— Chọn bài học —</option>
                  {lessons.map((l) => (
                    <option key={l.id} value={l.id}>{l.chapterTitle} › {l.title}</option>
                  ))}
                </UiSelect>
              </Field>
            )}
            <Field label="Gắn Bộ đề kiểm tra (Kho Đề thi)" wide hint="Lưu ý: khi ban hành môn học, Bộ đề gắn kèm phải ở trạng thái Chính thức.">
              <UiSelect
                className="t-input"
                value={paperSetId}
                onChange={(e) => {
                  setPaperSetId(e.target.value);
                  if (e.target.value) setBlueprintId('');
                }}
              >
                <option value="">— Không dùng Bộ đề (chọn Ma trận bên dưới) —</option>
                {(psReq.data?.items || []).map((ps) => (
                  <option key={ps.id} value={ps.id}>
                    [{ps.workflow_status}] {ps.code} - {ps.title} ({ps.total_questions} câu)
                  </option>
                ))}
              </UiSelect>
            </Field>
            {!paperSetId && (
              <Field label="Hoặc gắn Ma trận đề thi" wide>
                <UiSelect className="t-input" value={blueprintId} onChange={(e) => setBlueprintId(e.target.value)}>
                  <option value="">— Chọn Ma trận đề —</option>
                  {(bpReq.data?.items || []).map((bp) => (
                    <option key={bp.id} value={bp.id}>
                      [{bp.workflow_status}] {bp.code} - {bp.title} ({bp.total_questions} câu)
                    </option>
                  ))}
                </UiSelect>
              </Field>
            )}
            <Field label="Thời lượng (phút)">
              <input type="number" className="t-input tabular-nums" min={1} max={300} value={timeLimitMinutes} onChange={(e) => setTimeLimitMinutes(Number(e.target.value) || 45)} />
            </Field>
            <Field label="Số lượt tối đa / Điểm đạt (%)">
              <div style={{ display: 'flex', gap: 8 }}>
                <input type="number" className="t-input tabular-nums" min={1} max={20} value={maxAttempts} onChange={(e) => setMaxAttempts(Number(e.target.value) || 1)} />
                <input type="number" className="t-input tabular-nums" min={0} max={100} value={passScorePct} onChange={(e) => setPassScorePct(Number(e.target.value) || 50)} />
              </div>
            </Field>
          </form>
        </Modal>
      )}
    </Card>
  );
};

// ------------------------------------------------------------------ Status dropdown (header quick switcher)

const COURSE_STATUS_MENU: Array<{
  value: CourseStatus;
  label: string;
  desc: string;
  tone: 'warning' | 'success' | 'danger' | 'muted';
}> = [
  { value: 'DRAFT', label: 'Bản nháp', desc: 'Chưa công bố cho học viên', tone: 'warning' },
  { value: 'PUBLISHED', label: 'Đã xuất bản', desc: 'Hiển thị với học viên các lớp sử dụng', tone: 'success' },
  { value: 'INACTIVE', label: 'Ngừng hoạt động', desc: 'Tạm ngừng, không liên kết lớp mới', tone: 'danger' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ', desc: 'Ẩn khỏi danh sách mặc định, giữ dữ liệu', tone: 'muted' },
];

const CourseStatusDropdown: React.FC<{
  status: CourseStatus;
  disabled?: boolean;
  onSelect: (next: CourseStatus) => void;
}> = ({ status, disabled, onSelect }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const current = COURSE_STATUS_MENU.find((o) => o.value === status) || COURSE_STATUS_MENU[0];

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="t-status-menu" ref={wrapRef}>
      <button
        type="button"
        className={`t-btn t-status-trigger t-status-trigger--${current.tone}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        title={disabled ? 'Môn học đang chờ phê duyệt ban hành — tạm khóa đổi trạng thái' : 'Điều chỉnh trạng thái môn học'}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`t-status-dot t-status-dot--${current.tone}`} aria-hidden="true" />
        <span>{current.label}</span>
        <IconChevronDown size={14} className={open ? 't-status-chevron is-open' : 't-status-chevron'} />
      </button>
      {open && (
        <div className="t-status-menu__panel" role="menu" aria-label="Chọn trạng thái môn học">
          <div className="t-status-menu__heading">Điều chỉnh trạng thái</div>
          {COURSE_STATUS_MENU.map((opt) => {
            const active = opt.value === status;
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`t-status-menu__item${active ? ' is-active' : ''}`}
                onClick={() => {
                  setOpen(false);
                  if (!active) onSelect(opt.value);
                }}
              >
                <span className={`t-status-dot t-status-dot--${opt.tone}`} aria-hidden="true" />
                <span className="t-status-menu__text">
                  <strong>{opt.label}</strong>
                  <span>{opt.desc}</span>
                </span>
                {active && (
                  <span className="t-status-menu__check" aria-hidden="true">
                    <IconCheck size={15} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ------------------------------------------------------------------ Page

export const CourseDetailPage: React.FC = () => {
  const { courseId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const section = resolveSection(params.get('section'), params.get('scope'));
  const infoSubTab = resolveInfoSubTab(params.get('sub'));
  const navigate = useNavigate();
  const toast = useToast();
  const { data, setData, error, loading, reload } = useAsync(() => teachingApi.course(courseId), [courseId]);
  useBreadcrumbTrail(data ? [{ label: data.code }] : []);
  const me = useAsync(() => teachingApi.me(), []);
  const [editOpen, setEditOpen] = useState(false);
  const [statusConfirm, setStatusConfirm] = useState<CourseStatus | null>(null);
  const [dupOpen, setDupOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [openingVersion, setOpeningVersion] = useState(false);

  if (loading && !data) return <Loading rows={5} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const c = data;
  const canManage = c.capabilities.can_manage;
  const canDeletePerm = c.capabilities.can_delete ?? canManage;
  const lifecycleStatus = c.lifecycle_status || 'DRAFT';
  const isDraftEditable = canManage && lifecycleStatus === 'DRAFT';
  const canDeleteCourse = canDeletePerm && c.classes.length === 0;
  const authorInstructors =
    Array.isArray(c.author_instructors) && c.author_instructors.length > 0
      ? c.author_instructors.filter((u) => u?.full_name)
      : c.instructor_name
        ? [{ id: c.instructor_id, code: '', full_name: c.instructor_name }]
        : [];
  const authorIdSet = new Set(authorInstructors.map((u) => u.id).filter(Boolean));
  const extraTeachingInstructors = (Array.isArray(c.teaching_instructors) ? c.teaching_instructors : []).filter(
    (u) => u?.full_name && (!u.id || !authorIdSet.has(u.id))
  );

  const openNewDraftVersion = async () => {
    setOpeningVersion(true);
    try {
      const r = await masterApi.transitionCourseLifecycle(c.id, { action: 'START_NEW_VERSION' });
      toast({
        tone: 'success',
        title: 'Đã mở phiên bản biên soạn mới',
        detail: `Mã phiên bản mới: ${r.version_code}`,
      });
      reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể mở phiên bản mới', detail: errMsg(ex) });
    } finally {
      setOpeningVersion(false);
    }
  };

  const STATUS_TEXT: Record<CourseStatus, string> = {
    PUBLISHED: 'Khóa học sẽ hiển thị với học viên của các lớp đang sử dụng (chỉ những bài học đã xuất bản).',
    DRAFT: 'Học viên sẽ không còn thấy nội dung khóa học cho tới khi xuất bản lại.',
    INACTIVE: 'Khóa học ngừng hoạt động: học viên không truy cập được và không thể liên kết với lớp mới.',
    ARCHIVED: 'Khóa học được lưu trữ, ẩn khỏi danh sách mặc định. Dữ liệu được giữ nguyên.',
  };

  const generalInfoCard = (
    <Card title="Thông tin chung">
      {c.thumbnail_url && (
        <div className="t-img-preview t-course-cover-preview" style={{ marginBottom: 16 }}>
          <SmartImage src={c.thumbnail_url} alt={c.title} />
          {c.thumbnail_url.startsWith('data:image/') && (
            <div className="t-course-cover-scrim">
              <span className="t-course-cover-scrim__code tabular-nums">{c.code}</span>
              <strong>{c.title}</strong>
            </div>
          )}
        </div>
      )}
      <dl className="t-dl t-dl--course-info">
        <dt>Mã môn học</dt>
        <dd className="tabular-nums">{c.code}</dd>
        {c.subject && (
          <>
            <dt>Lĩnh vực / Bộ môn</dt>
            <dd>{c.subject}</dd>
          </>
        )}
        <dt>Khoa / Đơn vị chủ quản</dt>
        <dd>{c.department_name || <span className="t-sub">Chưa phân đơn vị</span>}</dd>
        {Array.isArray(c.department_relations) &&
          c.department_relations.filter((r) => r.relation_type === 'CO_TEACHING').length > 0 && (
            <>
              <dt>Đơn vị phối hợp</dt>
              <dd>
                {c.department_relations
                  .filter((r) => r.relation_type === 'CO_TEACHING')
                  .map((r) => r.department_name || r.department_code)
                  .filter(Boolean)
                  .join(', ')}
              </dd>
            </>
          )}
        <dt>Đội ngũ giảng viên biên soạn</dt>
        <dd>
          {authorInstructors.length > 0 ? (
            authorInstructors
              .map((u, idx) => `${u.full_name}${idx === 0 && authorInstructors.length > 1 ? ' (Chính)' : ''}`)
              .join(', ')
          ) : c.instructor_name ? (
            c.instructor_name
          ) : (
            <span className="t-sub">Chưa cập nhật</span>
          )}
        </dd>
        {(Array.isArray(c.teaching_instructors) && c.teaching_instructors.length > 0) || extraTeachingInstructors.length > 0 ? (
          <>
            <dt>Giảng viên đứng lớp (theo Lớp môn học)</dt>
            <dd>
              {(c.teaching_instructors && c.teaching_instructors.length > 0
                ? c.teaching_instructors
                : extraTeachingInstructors
              )
                .map((u) => u.full_name)
                .filter(Boolean)
                .join(', ')}
            </dd>
          </>
        ) : null}
        {[
          ['Mô tả / Mục tiêu học tập', c.description],
          ['Đối tượng học', c.target_audience],
        ].map(([k, v]) => (
          <React.Fragment key={k}>
            <dt>{k}</dt>
            <dd style={{ whiteSpace: 'pre-line' }}>{v || <span className="t-sub">Chưa cập nhật</span>}</dd>
          </React.Fragment>
        ))}
      </dl>
    </Card>
  );

  return (
    <div className="t-page t-course-detail-page">
      <div className="t-course-hero">
        <PageHeader
          title={c.title}
          subtitle={
            <span className="t-course-hero__meta">
              <span className="t-code-plain tabular-nums">{c.code}</span>
              {c.department_name && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{c.department_name}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Cập nhật {fmtDate(c.updated_at)}</span>
            </span>
          }
          actions={
            <>
              {canManage && (
                <CourseStatusDropdown
                  status={c.status}
                  disabled={lifecycleStatus === 'PENDING_APPROVAL'}
                  onSelect={(next) => setStatusConfirm(next)}
                />
              )}
              {canManage && lifecycleStatus === 'PUBLISHED' && (
                <Btn variant="primary" loading={openingVersion} onClick={openNewDraftVersion} icon={<IconPlus size={15} />}>
                  Mở phiên bản biên soạn mới
                </Btn>
              )}
              {isDraftEditable && (
                <Btn variant="primary" icon={<IconPencil size={15} />} onClick={() => setEditOpen(true)}>
                  Sửa thông tin
                </Btn>
              )}
              {c.capabilities.can_duplicate && (
                <Btn variant="secondary" icon={<IconCopy size={15} />} onClick={() => setDupOpen(true)}>
                  Sao chép
                </Btn>
              )}
              {canDeletePerm && (
                <Btn
                  variant="danger"
                  icon={<IconTrash size={15} />}
                  disabled={!canDeleteCourse}
                  onClick={() => setDeleteOpen(true)}
                  title={
                    c.classes.length > 0
                      ? 'Không thể xóa môn học đã đưa vào sử dụng cho lớp học'
                      : 'Xóa môn học'
                  }
                >
                  Xóa môn học
                </Btn>
              )}
            </>
          }
        />

        <nav className="t-sidenav t-course-nav" aria-label="Mục quản lý môn học">
          {SECTIONS.map((s) => (
            <button key={s.id} type="button" aria-current={section === s.id} onClick={() => setParams({ section: s.id })}>
              {s.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="t-split">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
          {section === 'info' && (
            <CourseTrainingProfileSection
              course={c}
              generalInfoNode={generalInfoCard}
              ownershipNode={<CourseOwnershipPanel courseId={c.id} onChanged={reload} />}
              activeSubTab={infoSubTab}
              onSubTabChange={(next) => setParams({ section: 'info', sub: next })}
              onChanged={reload}
            />
          )}

          {section === 'content' && <OutlineEditor course={c} onChanged={reload} setOutline={(o) => setData({ ...c, outline: o })} />}
          {section === 'banks' && <BanksPage key={`course-banks-${c.id}`} embeddedCourseId={c.id} lockedScope="TEACHING_BANK" />}
          {section === 'exam-bank' && <BanksPage key={`course-exam-bank-${c.id}`} embeddedCourseId={c.id} lockedScope="EXAM_BANK" />}
          {section === 'versions' && <VersionsSection course={c} onCourseChanged={reload} />}
          {section === 'wiki' && <CourseWikiPanel courseId={c.id} />}

          {section === 'classes' && (
            <Card
              title="Lớp học đang sử dụng môn học"
              actions={
                <Link className="t-btn t-btn--secondary t-btn--small" to="/teaching/curricula">
                  Mở Khung chương trình
                </Link>
              }
            >
              <div className="m-semantic-notice" data-tone="info" style={{ marginBottom: 14 }}>
                Môn học luôn được đóng gói vào <strong>Khung chương trình</strong>. Khi tạo <strong>Khóa học</strong> từ khung đã ban hành, hệ thống tự động tạo lớp môn học tương ứng.
              </div>
              {c.classes.length === 0 ? (
                <EmptyState
                  title="Chưa có lớp môn học nào áp dụng môn học này"
                  text="Hãy đưa môn học này vào một Khung chương trình, ban hành khung rồi tạo Khóa học để tự động sinh lớp môn học."
                />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead><tr><th>Lớp</th><th>Trạng thái</th><th className="num">Học viên</th></tr></thead>
                    <tbody>
                      {c.classes.map((k) => (
                        <tr key={k.id}>
                          <td><Link className="t-row-link" to={`/teaching/classes/${k.id}`}>{k.code}</Link><span className="t-sub">{k.title}</span></td>
                          <td><Badge kind="class" value={k.status} /></td>
                          <td className="num">{k.student_count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>

      {editOpen && me.data && (
        <CourseFormModal
          course={c}
          canPickInstructor={me.data.can_pick_instructor}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            reload();
          }}
        />
      )}
      {statusConfirm && (
        <ConfirmDialog
          title="Đổi trạng thái môn học?"
          message={STATUS_TEXT[statusConfirm]}
          confirmLabel="Xác nhận"
          danger={statusConfirm === 'ARCHIVED' || statusConfirm === 'INACTIVE'}
          onCancel={() => setStatusConfirm(null)}
          onConfirm={async () => {
            try {
              await teachingApi.setCourseStatus(c.id, statusConfirm);
              setStatusConfirm(null);
              toast({ tone: 'success', title: 'Đã cập nhật trạng thái môn học' });
              reload();
            } catch (ex) {
              setStatusConfirm(null);
              toast({ tone: 'error', title: 'Không thể đổi trạng thái môn học', detail: formatUnofficialCoursePublishError(ex) });
            }
          }}
        />
      )}
      {dupOpen && (
        <ConfirmDialog
          title="Sao chép môn học?"
          message="Hệ thống tạo một môn học mới ở trạng thái Bản nháp với toàn bộ chương, bài học (bản nháp) và tài liệu. Lớp đang dùng môn gốc không bị ảnh hưởng."
          confirmLabel="Tạo bản sao"
          onCancel={() => setDupOpen(false)}
          onConfirm={async () => {
            const copy = await teachingApi.duplicateCourse(c.id, {});
            setDupOpen(false);
            toast({ tone: 'success', title: 'Đã tạo bản sao', detail: copy.code });
            navigate(`/teaching/courses/${copy.id}`);
          }}
        />
      )}
      {deleteOpen && (
        <ConfirmDialog
          title="Xác nhận xóa môn học"
          message={`Bạn có chắc muốn xóa môn học "${c.code} — ${c.title}"? Thao tác này không thể hoàn tác.`}
          confirmLabel="Xóa môn học"
          danger
          onCancel={() => setDeleteOpen(false)}
          onConfirm={async () => {
            try {
              await teachingApi.deleteCourse(c.id);
              setDeleteOpen(false);
              toast({ tone: 'success', title: 'Đã xóa môn học', detail: `${c.code} · ${c.title}` });
              navigate('/teaching/courses');
            } catch (ex) {
              setDeleteOpen(false);
              toast({ tone: 'error', title: 'Không thể xóa môn học', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </div>
  );
};
