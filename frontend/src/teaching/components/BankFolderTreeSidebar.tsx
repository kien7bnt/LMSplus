/**
 * Cây Đề cương Ngân hàng đồng bộ 4 cấp (Môn học -> Chủ đề -> Chương -> Bài học)
 * Khớp giao diện mẫu EduMate Đề cương: Thu gọn/Mở rộng tất cả, Tìm nhánh đề cương,
 * Nút thu gọn sidebar & Bộ lọc nhanh theo Môn học cho cả Kho Giảng dạy và Kho Khảo thí.
 */
import React, { useMemo, useState } from 'react';
import type { BankScope, BankTreeCourse } from '../api';
import { Btn, ErrorState, Loading, SearchInput, UiSelect } from '../ui';
import {
  IconBookOpen,
  IconChevronDown,
  IconChevronRight,
  IconFile,
  IconFolderTree,
  IconLayers,
} from './Icons';

export type BankTreeSelectedNode =
  | { level: 'ALL' }
  | { level: 'COURSE'; courseId: string; title: string; canEdit: boolean }
  | { level: 'TOPIC'; courseId: string; topicId: string; title: string; canEdit: boolean }
  | { level: 'CHAPTER'; courseId: string; topicId?: string; chapterId: string; title: string; canEdit: boolean }
  | { level: 'LESSON'; courseId: string; topicId: string; chapterId: string; lessonId: string; title: string; canEdit: boolean };

/** Đếm tổng số bài kiểm tra mẫu khớp đúng nút Đề cương đang chọn. */
export function countExamTemplatesInNode(courses: BankTreeCourse[], node: BankTreeSelectedNode): number {
  if (node.level === 'ALL') {
    return courses.reduce((sum, c) => sum + (c.exam_templates_count || 0), 0);
  }
  const crs = courses.find((c) => c.id === node.courseId);
  if (!crs) return 0;
  if (node.level === 'COURSE') return crs.exam_templates_count || 0;
  if (node.level === 'TOPIC') {
    return crs.topics.find((t) => t.id === node.topicId)?.exam_templates_count || 0;
  }
  for (const tp of crs.topics) {
    for (const ch of tp.chapters) {
      if (node.level === 'CHAPTER' && ch.id === node.chapterId) {
        return ch.exam_templates_count || 0;
      }
      if (node.level === 'LESSON') {
        const l = ch.lessons.find((item) => item.id === node.lessonId);
        if (l) return l.exam_templates_count || 0;
      }
    }
  }
  return 0;
}

type CountableTreeNode = {
  questions_count?: number;
  assignments_count?: number;
  exam_templates_count?: number;
  resources_count?: number;
  blueprints_count?: number;
  paper_sets_count?: number;
};

function getNodeTabCount(
  node: CountableTreeNode,
  activeTab: BankFolderTreeSidebarProps['activeTab'],
  level: 'ALL' | 'COURSE' | 'TOPIC' | 'CHAPTER' | 'LESSON'
): number | null {
  if (activeTab === 'blueprints') {
    return level === 'ALL' || level === 'COURSE' ? Number(node.blueprints_count || 0) : null;
  }
  if (activeTab === 'paper_sets') {
    return level === 'ALL' || level === 'COURSE' ? Number(node.paper_sets_count || 0) : null;
  }
  if (activeTab === 'assessments') {
    return Number(node.assignments_count || 0) + Number(node.exam_templates_count || 0);
  }
  if (activeTab === 'assignments') {
    return Number(node.assignments_count || 0);
  }
  if (activeTab === 'exam_templates') {
    return Number(node.exam_templates_count || 0);
  }
  if (activeTab === 'resources') {
    return Number(node.resources_count || 0);
  }
  return Number(node.questions_count || 0);
}

interface BankFolderTreeSidebarProps {
  bankScope: BankScope;
  activeTab?: 'questions' | 'assignments' | 'exam_templates' | 'assessments' | 'blueprints' | 'paper_sets' | 'resources';
  courses: BankTreeCourse[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  selected: BankTreeSelectedNode;
  onSelect: (node: BankTreeSelectedNode) => void;
  hideCourseHeader?: boolean;
  onCloseMobile?: () => void;
  className?: string;
}

const stripNodePrefix = (title: string, kind: 'topic' | 'chapter' | 'lesson'): string => {
  const s = String(title || '').trim();
  if (!s) return '';
  if (kind === 'topic') return s.replace(/^Chủ đề\s*\d+\s*[:.\-–]?\s*/i, '').trim() || s;
  if (kind === 'chapter') return s.replace(/^Chương\s*\d+\s*[:.\-–]?\s*/i, '').trim() || s;
  return s.replace(/^Bài\s*\d+(?:\.\d+)?\s*[:.\-–]?\s*/i, '').trim() || s;
};

export const BankFolderTreeSidebar: React.FC<BankFolderTreeSidebarProps> = ({
  bankScope,
  activeTab = 'questions',
  courses,
  loading,
  error,
  onRetry,
  selected,
  onSelect,
  hideCourseHeader = false,
  onCloseMobile,
  className = '',
}) => {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [focusedCourseId, setFocusedCourseId] = useState<string>('');

  const activeFocusedCourseId = useMemo(() => {
    if (focusedCourseId && courses.some((c) => c.id === focusedCourseId)) return focusedCourseId;
    if (selected.level !== 'ALL' && courses.some((c) => c.id === selected.courseId)) {
      return focusedCourseId ? selected.courseId : '';
    }
    return '';
  }, [focusedCourseId, courses, selected]);

  const displayedCourses = useMemo(() => {
    if (activeFocusedCourseId) {
      return courses.filter((c) => c.id === activeFocusedCourseId);
    }
    return courses;
  }, [courses, activeFocusedCourseId]);

  const nodeTags = useMemo(() => {
    const topicTags = new Map<string, string>();
    const chapterTags = new Map<string, string>();
    const lessonTags = new Map<string, string>();
    for (const crs of courses) {
      let chapterSeq = 0;
      crs.topics.forEach((tp, tpIdx) => {
        topicTags.set(tp.id, `Chủ đề ${tpIdx + 1}`);
        tp.chapters.forEach((ch) => {
          chapterSeq += 1;
          const chNum = chapterSeq;
          chapterTags.set(ch.id, `Chương ${chNum}`);
          ch.lessons.forEach((l, lIdx) => {
            lessonTags.set(l.id, `Bài ${chNum}.${lIdx + 1}`);
          });
        });
      });
    }
    return { topicTags, chapterTags, lessonTags };
  }, [courses]);

  const isExpanded = (id: string, map = expanded) => {
    if (search.trim()) return true;
    if (id in map) return map[id];
    if (
      selected.level === 'LESSON' &&
      (id === selected.courseId || id === selected.topicId || id === selected.chapterId)
    ) {
      return true;
    }
    if (selected.level === 'CHAPTER' && (id === selected.courseId || (selected.topicId && id === selected.topicId))) {
      return true;
    }
    if (selected.level === 'TOPIC' && id === selected.courseId) {
      return true;
    }
    if (activeFocusedCourseId && id === activeFocusedCourseId) return true;
    if (hideCourseHeader && courses[0]?.topics[0]?.id === id) return true;
    return courses[0]?.id === id;
  };

  const toggleExpand = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !isExpanded(id, prev) }));
  };

  const setAllExpanded = (open: boolean) => {
    const next: Record<string, boolean> = {};
    for (const crs of courses) {
      next[crs.id] = open;
      for (const tp of crs.topics) {
        next[tp.id] = open;
        for (const ch of tp.chapters) {
          next[ch.id] = open;
        }
      }
    }
    setExpanded(next);
  };

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return displayedCourses;
    return displayedCourses
      .map((crs) => {
        const crsMatch = crs.title.toLowerCase().includes(q) || crs.code.toLowerCase().includes(q);
        if (crsMatch) return crs;
        const matchedTopics = crs.topics
          .map((tp) => {
            const tpTag = (nodeTags.topicTags.get(tp.id) || '').toLowerCase();
            const tpMatch = tp.title.toLowerCase().includes(q) || tp.code.toLowerCase().includes(q) || tpTag.includes(q);
            if (tpMatch) return tp;
            const matchedChapters = tp.chapters
              .map((ch) => {
                const chTag = (nodeTags.chapterTags.get(ch.id) || '').toLowerCase();
                const chMatch = ch.title.toLowerCase().includes(q) || ch.code.toLowerCase().includes(q) || chTag.includes(q);
                if (chMatch) return ch;
                const matchedLessons = ch.lessons.filter((l) => {
                  const lTag = (nodeTags.lessonTags.get(l.id) || '').toLowerCase();
                  return l.title.toLowerCase().includes(q) || l.code.toLowerCase().includes(q) || lTag.includes(q);
                });
                return matchedLessons.length > 0 ? { ...ch, lessons: matchedLessons } : null;
              })
              .filter(Boolean) as typeof tp.chapters;
            return matchedChapters.length > 0 ? { ...tp, chapters: matchedChapters } : null;
          })
          .filter(Boolean) as typeof crs.topics;
        return matchedTopics.length > 0 ? { ...crs, topics: matchedTopics } : null;
      })
      .filter(Boolean) as BankTreeCourse[];
  }, [displayedCourses, search, nodeTags]);

  const selectAndClose = (node: BankTreeSelectedNode) => {
    onSelect(node);
    onCloseMobile?.();
  };

  const handleCourseQuickChange = (cid: string) => {
    setFocusedCourseId(cid);
    if (!cid) {
      onSelect({ level: 'ALL' });
    } else {
      const crs = courses.find((c) => c.id === cid);
      if (crs) {
        onSelect({ level: 'COURSE', courseId: crs.id, title: crs.title, canEdit: crs.can_edit });
        setExpanded((prev) => ({ ...prev, [crs.id]: true }));
      }
    }
  };

  const rootLabel =
    activeTab === 'assignments'
      ? 'Tất cả bài tập'
      : activeTab === 'exam_templates'
        ? 'Tất cả bài kiểm tra'
        : activeTab === 'assessments'
          ? 'Tất cả bài tập/kiểm tra'
          : activeTab === 'blueprints'
            ? bankScope === 'EXAM_BANK'
              ? 'Tất cả ma trận đề thi'
              : 'Tất cả ma trận kiểm tra'
            : activeTab === 'paper_sets'
              ? 'Tất cả đề thi'
              : activeTab === 'resources'
                ? 'Tất cả tài liệu'
                : activeFocusedCourseId
                  ? 'Tất cả câu hỏi'
                  : bankScope === 'EXAM_BANK'
                    ? 'Tất cả câu hỏi khảo thí'
                    : 'Tất cả câu hỏi';

  const rootCount = useMemo(() => {
    const scopeCourses = activeFocusedCourseId
      ? courses.filter((c) => c.id === activeFocusedCourseId)
      : displayedCourses;
    const sum = scopeCourses.reduce((acc, c) => acc + (getNodeTabCount(c, activeTab, 'COURSE') ?? 0), 0);
    return activeTab === 'blueprints' || activeTab === 'paper_sets' ? sum : sum;
  }, [activeFocusedCourseId, activeTab, courses, displayedCourses]);

  const isRootActive =
    selected.level === 'ALL' ||
    (Boolean(activeFocusedCourseId) && selected.level === 'COURSE' && selected.courseId === activeFocusedCourseId) ||
    (hideCourseHeader && selected.level === 'COURSE');

  return (
    <aside className={`em-tree-card ${className}`} aria-label="Cây đề cương ngân hàng câu hỏi">
      <div className="trn-master-pane__toolbar">
        <div className="em-tree-head">
          <strong style={{ fontSize: 14 }}>Cây đề cương</strong>
          {onCloseMobile && (
            <Btn small variant="ghost" onClick={onCloseMobile} aria-label="Đóng cây đề cương">
              Đóng
            </Btn>
          )}
        </div>

        {courses.length > 1 && (
          <UiSelect
            className="t-input em-tree-course-select"
            aria-label="Chọn môn học hiển thị đề cương"
            value={activeFocusedCourseId}
            onChange={(e) => handleCourseQuickChange(e.target.value)}
          >
            <option value="">Tất cả môn học</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} - {c.title}
              </option>
            ))}
          </UiSelect>
        )}

        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm nhánh đề cương…"
          label="Tìm nhánh đề cương"
        />

        {courses.length > 0 && (
          <div className="trn-master-pane__controls">
            <div style={{ display: 'inline-flex', gap: 4 }}>
              <Btn small variant="ghost" onClick={() => setAllExpanded(true)}>
                Mở hết
              </Btn>
              <Btn small variant="ghost" onClick={() => setAllExpanded(false)}>
                Gập hết
              </Btn>
            </div>
          </div>
        )}
      </div>

      <div
        className={`trn-master-pane__scroll${loading && courses.length > 0 ? ' em-refreshing' : ''}`}
        role="tree"
        aria-label="Cấu trúc đề cương"
      >
        <button
          type="button"
          className={`trn-tree-node${isRootActive ? ' is-selected' : ''}`}
          title={rootLabel}
          aria-current={isRootActive ? 'true' : undefined}
          onClick={() => {
            if (activeFocusedCourseId) {
              const crs = courses.find((c) => c.id === activeFocusedCourseId);
              if (crs) {
                selectAndClose({ level: 'COURSE', courseId: crs.id, title: crs.title, canEdit: crs.can_edit });
                return;
              }
            }
            if (hideCourseHeader && courses.length === 1) {
              const crs = courses[0];
              selectAndClose({ level: 'COURSE', courseId: crs.id, title: crs.title, canEdit: crs.can_edit });
              return;
            }
            selectAndClose({ level: 'ALL' });
          }}
        >
          <IconBookOpen size={14} />
          <span className="trn-tree-node__label">{rootLabel}</span>
          <span className="em-tree-count">{rootCount}</span>
        </button>

        {loading && courses.length === 0 && <Loading rows={4} />}
        {Boolean(error) && <ErrorState error={error} onRetry={onRetry} />}

        {courses.length > 0 &&
          filteredCourses.map((crs) => {
            const crsOpen = isExpanded(crs.id);
            const crsActive = selected.level === 'COURSE' && selected.courseId === crs.id;
            const showCourseHeader = !hideCourseHeader && !activeFocusedCourseId;

            const renderCourseTopics = () =>
              crs.topics.map((tp) => {
                const tpOpen = isExpanded(tp.id);
                const tpActive = selected.level === 'TOPIC' && selected.topicId === tp.id;
                const tpTag = nodeTags.topicTags.get(tp.id);
                const tpClean = stripNodePrefix(tp.title, 'topic');
                const tpDisplay = tpTag ? `${tpTag}: ${tpClean}` : tpClean;
                return (
                  <div key={tp.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <div style={{ display: 'flex', alignItems: 'center', marginLeft: showCourseHeader ? 20 : 0 }}>
                      <button
                        type="button"
                        className={`trn-tree-node${tpActive ? ' is-selected' : ''}`}
                        style={{ flex: 1, minWidth: 0 }}
                        title={tpDisplay}
                        aria-current={tpActive ? 'true' : undefined}
                        onClick={() =>
                          selectAndClose({
                            level: 'TOPIC',
                            courseId: crs.id,
                            topicId: tp.id,
                            title: tp.title,
                            canEdit: crs.can_edit,
                          })
                        }
                      >
                        {tp.chapters.length > 0 ? (
                          <span
                            role="button"
                            tabIndex={-1}
                            aria-label={tpOpen ? `Thu gọn ${tpDisplay}` : `Mở rộng ${tpDisplay}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleExpand(tp.id);
                            }}
                            style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)' }}
                          >
                            {tpOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                          </span>
                        ) : (
                          <span aria-hidden="true" style={{ width: 14, flexShrink: 0 }} />
                        )}
                        <IconFolderTree size={14} />
                        <span className="trn-tree-node__label">{tpDisplay}</span>
                        {getNodeTabCount(tp, activeTab, 'TOPIC') !== null && (
                          <span className="em-tree-count">{getNodeTabCount(tp, activeTab, 'TOPIC')}</span>
                        )}
                      </button>
                    </div>

                    {tpOpen &&
                      tp.chapters.map((ch) => {
                        const chOpen = isExpanded(ch.id);
                        const chActive = selected.level === 'CHAPTER' && selected.chapterId === ch.id;
                        const chTag = nodeTags.chapterTags.get(ch.id);
                        const chClean = stripNodePrefix(ch.title, 'chapter');
                        const chDisplay = chTag ? `${chTag}: ${chClean}` : chClean;
                        return (
                          <div key={ch.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <div style={{ display: 'flex', alignItems: 'center', marginLeft: showCourseHeader ? 40 : 20 }}>
                              <button
                                type="button"
                                className={`trn-tree-node${chActive ? ' is-selected' : ''}`}
                                style={{ flex: 1, minWidth: 0 }}
                                title={chDisplay}
                                aria-current={chActive ? 'true' : undefined}
                                onClick={() =>
                                  selectAndClose({
                                    level: 'CHAPTER',
                                    courseId: crs.id,
                                    topicId: tp.id,
                                    chapterId: ch.id,
                                    title: ch.title,
                                    canEdit: crs.can_edit,
                                  })
                                }
                              >
                                {ch.lessons.length > 0 ? (
                                  <span
                                    role="button"
                                    tabIndex={-1}
                                    aria-label={chOpen ? `Thu gọn ${chDisplay}` : `Mở rộng ${chDisplay}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleExpand(ch.id);
                                    }}
                                    style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)' }}
                                  >
                                    {chOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                                  </span>
                                ) : (
                                  <span aria-hidden="true" style={{ width: 14, flexShrink: 0 }} />
                                )}
                                <IconLayers size={14} />
                                <span className="trn-tree-node__label">{chDisplay}</span>
                                {getNodeTabCount(ch, activeTab, 'CHAPTER') !== null && (
                                  <span className="em-tree-count">{getNodeTabCount(ch, activeTab, 'CHAPTER')}</span>
                                )}
                              </button>
                            </div>

                            {chOpen &&
                              ch.lessons.map((l) => {
                                const lActive = selected.level === 'LESSON' && selected.lessonId === l.id;
                                const lTag = nodeTags.lessonTags.get(l.id);
                                const lClean = stripNodePrefix(l.title, 'lesson');
                                const lDisplay = lTag ? `${lTag}: ${lClean}` : lClean;
                                return (
                                  <div
                                    key={l.id}
                                    style={{ display: 'flex', alignItems: 'center', marginLeft: showCourseHeader ? 64 : 48 }}
                                  >
                                    <button
                                      type="button"
                                      className={`trn-tree-node${lActive ? ' is-selected' : ''}`}
                                      style={{ flex: 1, minWidth: 0 }}
                                      title={lDisplay}
                                      aria-current={lActive ? 'true' : undefined}
                                      onClick={() =>
                                        selectAndClose({
                                          level: 'LESSON',
                                          courseId: crs.id,
                                          topicId: tp.id,
                                          chapterId: ch.id,
                                          lessonId: l.id,
                                          title: l.title,
                                          canEdit: crs.can_edit,
                                        })
                                      }
                                    >
                                      <IconFile size={13} />
                                      <span className="trn-tree-node__label">{lDisplay}</span>
                                      {getNodeTabCount(l, activeTab, 'LESSON') !== null && (
                                        <span className="em-tree-count">{getNodeTabCount(l, activeTab, 'LESSON')}</span>
                                      )}
                                    </button>
                                  </div>
                                );
                              })}
                          </div>
                        );
                      })}
                  </div>
                );
              });

            const crsDisplay = `${crs.code} - ${crs.title}`;
            return (
              <div key={crs.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {showCourseHeader && (
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <button
                      type="button"
                      className={`trn-tree-node${crsActive ? ' is-selected' : ''}`}
                      style={{ flex: 1, minWidth: 0 }}
                      title={crsDisplay}
                      aria-current={crsActive ? 'true' : undefined}
                      onClick={() =>
                        selectAndClose({ level: 'COURSE', courseId: crs.id, title: crs.title, canEdit: crs.can_edit })
                      }
                    >
                      <span
                        role="button"
                        tabIndex={-1}
                        aria-label={crsOpen ? `Thu gọn ${crs.title}` : `Mở rộng ${crs.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpand(crs.id);
                        }}
                        style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)' }}
                      >
                        {crsOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                      </span>
                      <IconBookOpen size={14} />
                      <span className="trn-tree-node__label">
                        <strong>{crs.code}</strong> - {crs.title}
                      </span>
                      {getNodeTabCount(crs, activeTab, 'COURSE') !== null && (
                        <span className="em-tree-count">{getNodeTabCount(crs, activeTab, 'COURSE')}</span>
                      )}
                    </button>
                  </div>
                )}

                {(showCourseHeader ? crsOpen : true) && renderCourseTopics()}
              </div>
            );
          })}
      </div>
    </aside>
  );
};
