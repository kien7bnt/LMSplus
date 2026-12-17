import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CourseDetail, OutlineChapter, masterApi, teachingApi } from '../../../api';
import { Badge, Btn, Card, ConfirmDialog, EmptyState, Tone, errMsg, useAsync, useToast } from '../../../ui';
import {
  IconArchiveBox,
  IconBookOpen,
  IconChevronDown,
  IconChevronRight,
  IconFile,
  IconFolderTree,
  IconLayers,
  IconPencil,
  IconPlus,
  IconRestore,
  IconSortOrder,
  IconTrash,
} from '../../../components/Icons';

export const CourseOutlineTab: React.FC<{
  course: CourseDetail;
  onChanged: () => void;
  setOutline: (o: OutlineChapter[]) => void;
}> = ({ course, onChanged, setOutline }) => {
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
        className="t-tree-branch t-tree-branch--chapter"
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
          className={`t-tree-row t-tree-row--chapter ${indentClass}${isSelected ? ' is-selected' : ''}${ch.status === 'ARCHIVED' ? ' is-archived' : ''}`}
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
            <IconLayers size={14} />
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
            <>
              {!reorderMode && (
                ch.status !== 'ARCHIVED' ? (
                  <button
                    type="button"
                    className="t-tree-add-btn"
                    aria-label={`Thêm bài học vào chương ${ch.title}`}
                    title="Thêm bài học vào chương này"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCollapsedChapters((p) => ({ ...p, [ch.id]: false }));
                      setAddingLessonChapterId(ch.id);
                      setNewLessonTitle('');
                    }}
                  >
                    <IconPlus size={14} />
                    <span>Thêm bài học</span>
                  </button>
                ) : (
                  <span className="t-tree-add-spacer" aria-hidden="true" />
                )
              )}
              <div className="t-tree-actions" onClick={(e) => e.stopPropagation()}>
                {reorderMode ? (
                  <>
                    <span className="t-tree-action-spacer" aria-hidden="true" />
                    <button type="button" className="t-tree-icon-btn" aria-label="Chuyển chương lên" title="Chuyển lên" disabled={ci === 0} onClick={() => moveChapter(ci, ci - 1)}>↑</button>
                    <button type="button" className="t-tree-icon-btn" aria-label="Chuyển chương xuống" title="Chuyển xuống" disabled={ci === outline.length - 1} onClick={() => moveChapter(ci, ci + 1)}>↓</button>
                  </>
                ) : (
                  <>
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
            </>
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
                    <IconBookOpen size={13} />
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
                  </div>

                  {editingLesson?.id !== l.id && !reorderMode && (
                    <Link
                      to={`/teaching/lessons/${l.id}`}
                      className="t-tree-add-btn"
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`${course.capabilities.can_edit_draft ? 'Soạn nội dung' : 'Xem nội dung'} bài ${l.title}`}
                      title={course.capabilities.can_edit_draft ? 'Chuyển sang trình soạn nội dung bài giảng' : 'Xem nội dung bài giảng'}
                    >
                      <IconFile size={13} />
                      <span>{course.capabilities.can_edit_draft ? 'Soạn nội dung' : 'Xem nội dung'}</span>
                    </Link>
                  )}

                  {editingLesson?.id !== l.id && (canManage || course.capabilities.can_edit_draft) && (
                    <div className="t-tree-actions" onClick={(e) => e.stopPropagation()}>
                      {reorderMode ? (
                        canManage && (
                          <>
                            <span className="t-tree-action-spacer" aria-hidden="true" />
                            <button type="button" className="t-tree-icon-btn" aria-label="Chuyển bài lên" title="Chuyển lên" disabled={li === 0} onClick={() => moveLesson(l.id, ch.id, li - 1)}>↑</button>
                            <button type="button" className="t-tree-icon-btn" aria-label="Chuyển bài xuống" title="Chuyển xuống" disabled={li === ch.lessons.length - 1} onClick={() => moveLesson(l.id, ch.id, li + 2)}>↓</button>
                          </>
                        )
                      ) : (
                        <>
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
                  icon={<IconPlus size={14} />}
                >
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
            <div key={tp.id} className={`t-tree-branch t-tree-branch--topic${isCollapsed ? ' is-collapsed' : ''}`}>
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
                  <IconFolderTree size={15} />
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
                  <>
                    <button
                      type="button"
                      className="t-tree-add-btn"
                      aria-label={`Thêm chương vào chủ đề ${tp.title}`}
                      title="Thêm chương vào chủ đề này"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCollapsedTopics((p) => ({ ...p, [tp.id]: false }));
                        setAddingChapterTopicId(tp.id);
                        setNewChapterTitle('');
                      }}
                    >
                      <IconPlus size={14} />
                      <span>Thêm chương</span>
                    </button>
                    <div className="t-tree-actions" onClick={(e) => e.stopPropagation()}>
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
                  </>
                )}
              </div>

              {!isCollapsed && (
                <div className="t-tree-children">
                  {topicChapters.length === 0 && addingChapterTopicId !== tp.id && (
                    <div className="t-tree-empty-topic">
                      Chưa có chương nào trong chủ đề này.
                    </div>
                  )}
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

        {(ungroupedChapters.length > 0 || addingChapterTopicId === '__ungrouped__') && (
          <div className="t-tree-branch t-tree-branch--topic">
            {topics.length > 0 && (
              <div className="t-tree-row t-tree-row--topic">
                <span className="t-tree-icon t-tree-icon--topic" aria-hidden="true">
                  <IconFolderTree size={15} />
                </span>
                <span className="t-tree-label t-tree-label--topic">Chương chưa gắn chủ đề</span>
                <div className="t-tree-tags">
                  <span className="t-tree-count tabular-nums">{ungroupedChapters.length} chương</span>
                </div>
                {canManage && !reorderMode && (
                  <>
                    <button
                      type="button"
                      className="t-tree-add-btn"
                      aria-label="Thêm chương mới"
                      title="Thêm chương mới"
                      onClick={() => {
                        setAddingChapterTopicId('__ungrouped__');
                        setNewChapterTitle('');
                      }}
                    >
                      <IconPlus size={14} />
                      <span>Thêm chương</span>
                    </button>
                    <div className="t-tree-actions">
                      <span className="t-tree-action-spacer" aria-hidden="true" />
                      <span className="t-tree-action-spacer" aria-hidden="true" />
                      <span className="t-tree-action-spacer" aria-hidden="true" />
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="t-tree-children">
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
          </div>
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
