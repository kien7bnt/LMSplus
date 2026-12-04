/**
 * Cây Đề cương Ngân hàng đồng bộ 4 cấp (Môn học -> Chủ đề -> Chương -> Bài học)
 * Khớp giao diện mẫu EduMate Đề cương: Thu gọn/Mở rộng tất cả, Tìm nhánh đề cương,
 * Nút thu gọn sidebar & Bộ lọc nhanh theo Môn học cho cả Kho Giảng dạy và Kho Khảo thí.
 */
import React, { useMemo, useState } from 'react';
import type { BankScope, BankTreeCourse } from '../api';
import { ErrorState, Loading } from '../ui';

export type BankTreeSelectedNode =
  | { level: 'ALL' }
  | { level: 'COURSE'; courseId: string; title: string; canEdit: boolean }
  | { level: 'TOPIC'; courseId: string; topicId: string; title: string; canEdit: boolean }
  | { level: 'CHAPTER'; courseId: string; topicId?: string; chapterId: string; title: string; canEdit: boolean }
  | { level: 'LESSON'; courseId: string; topicId: string; chapterId: string; lessonId: string; title: string; canEdit: boolean };

interface BankFolderTreeSidebarProps {
  bankScope: BankScope;
  courses: BankTreeCourse[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  selected: BankTreeSelectedNode;
  onSelect: (node: BankTreeSelectedNode) => void;
  hideCourseHeader?: boolean;
  onCloseMobile?: () => void;
  onCollapseSidebar?: () => void;
  className?: string;
}

export const BankFolderTreeSidebar: React.FC<BankFolderTreeSidebarProps> = ({
  bankScope,
  courses,
  loading,
  error,
  onRetry,
  selected,
  onSelect,
  hideCourseHeader = false,
  onCloseMobile,
  onCollapseSidebar,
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

  const allExpandableIds = useMemo(() => {
    const ids: string[] = [];
    for (const c of displayedCourses) {
      if (!hideCourseHeader && !activeFocusedCourseId) ids.push(c.id);
      for (const tp of c.topics) {
        if (tp.chapters.length > 0) ids.push(tp.id);
        for (const ch of tp.chapters) {
          if (ch.lessons.length > 0) ids.push(ch.id);
        }
      }
    }
    return ids;
  }, [displayedCourses, hideCourseHeader, activeFocusedCourseId]);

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
    if (activeFocusedCourseId && id === activeFocusedCourseId) return true;
    if (hideCourseHeader && courses[0]?.topics[0]?.id === id) return true;
    return courses[0]?.id === id;
  };

  const isAllExpanded = useMemo(() => {
    if (allExpandableIds.length === 0) return false;
    return allExpandableIds.every((id) => isExpanded(id));
  }, [allExpandableIds, expanded, search, activeFocusedCourseId, courses]);

  const toggleExpandAll = () => {
    const nextVal = !isAllExpanded;
    const nextMap: Record<string, boolean> = {};
    for (const id of allExpandableIds) nextMap[id] = nextVal;
    setExpanded(nextMap);
  };

  const toggleExpand = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !isExpanded(id, prev) }));
  };

  const getCount = (item: { questions_count: number }) => item.questions_count || 0;

  const totalCount = useMemo(
    () => displayedCourses.reduce((sum, c) => sum + getCount(c), 0),
    [displayedCourses]
  );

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

  const rootLabel = activeFocusedCourseId
    ? `Tất cả câu hỏi`
    : bankScope === 'EXAM_BANK'
      ? 'Tất cả câu hỏi thi'
      : 'Tất cả câu hỏi';

  const isRootActive =
    selected.level === 'ALL' ||
    (Boolean(activeFocusedCourseId) && selected.level === 'COURSE' && selected.courseId === activeFocusedCourseId) ||
    (hideCourseHeader && selected.level === 'COURSE');

  return (
    <aside className={`em-tree-card ${className}`} aria-label="Cây đề cương ngân hàng câu hỏi">
      <div className="em-tree-head">
        <div className="em-tree-head-title">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <line x1="8" y1="6" x2="21" y2="6" />
            <line x1="8" y1="12" x2="21" y2="12" />
            <line x1="8" y1="18" x2="21" y2="18" />
            <line x1="3" y1="6" x2="3.01" y2="6" />
            <line x1="3" y1="12" x2="3.01" y2="12" />
            <line x1="3" y1="18" x2="3.01" y2="18" />
          </svg>
          <span>Đề cương</span>
        </div>
        <div className="em-tree-head-actions">
          <button
            type="button"
            className="em-tree-tool-btn"
            onClick={toggleExpandAll}
            title={isAllExpanded ? 'Thu gọn tất cả nhánh' : 'Mở rộng tất cả nhánh'}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m7 15 5 5 5-5" />
              <path d="m7 9 5-5 5 5" />
            </svg>
            <span>{isAllExpanded ? 'Thu gọn' : 'Mở rộng'}</span>
          </button>
          {onCollapseSidebar && (
            <button
              type="button"
              className="em-tree-icon-btn"
              onClick={onCollapseSidebar}
              title="Thu gọn khung Đề cương"
              aria-label="Thu gọn khung Đề cương"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M9 3v18" />
                <path d="m15 15-3-3 3-3" />
              </svg>
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              className="em-tree-tool-btn"
              onClick={onCloseMobile}
              aria-label="Đóng cây đề cương"
            >
              Đóng
            </button>
          )}
        </div>
      </div>

      {courses.length > 1 && (
        <div>
          <select
            className="t-input em-tree-course-select"
            aria-label="Chọn môn học hiển thị đề cương"
            value={activeFocusedCourseId}
            onChange={(e) => handleCourseQuickChange(e.target.value)}
          >
            <option value="">Tất cả môn học ({courses.length})</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.title} ({getCount(c)})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="em-tree-search-wrap">
        <input
          type="text"
          className="em-tree-search em-tree-search--right-icon"
          placeholder="Tìm nhánh đề cương…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Tìm nhánh đề cương"
        />
        <span className="em-tree-search-icon em-tree-search-icon--right" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <circle cx="11" cy="11" r="7" />
            <path d="m21 21-4.3-4.3" />
          </svg>
        </span>
      </div>

      <div className={`em-tree-scroll${loading && courses.length > 0 ? ' em-refreshing' : ''}`}>
        <button
          type="button"
          className={`em-tree-item em-tree-item--root ${isRootActive ? 'is-active' : ''}`}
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
          <span className="em-tree-item__name">
            {rootLabel} (<span className="tabular-nums">{totalCount}</span>)
          </span>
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
                return (
                  <div key={tp.id} className="em-tree-branch" style={{ paddingLeft: showCourseHeader ? 14 : 0 }}>
                    <div className="em-tree-row">
                      {tp.chapters.length > 0 ? (
                        <button
                          type="button"
                          className="em-tree-chevron"
                          aria-label={tpOpen ? `Thu gọn ${tp.title}` : `Mở rộng ${tp.title}`}
                          aria-expanded={tpOpen}
                          onClick={() => toggleExpand(tp.id)}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                            {tpOpen ? <path d="m6 9 6 6 6-6" /> : <path d="m9 6 6 6-6 6" />}
                          </svg>
                        </button>
                      ) : (
                        <span className="em-tree-spacer" />
                      )}
                      <button
                        type="button"
                        className={`em-tree-item ${tpActive ? 'is-active' : ''}`}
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
                        <span className="em-tree-item__content">
                          {tpTag && <span className="em-tree-tag em-tree-tag--topic">{tpTag}</span>}
                          <span className="em-tree-item__name">{tp.title}</span>
                        </span>
                        <span className="em-tree-count">{getCount(tp)}</span>
                      </button>
                    </div>

                    {tpOpen &&
                      tp.chapters.map((ch) => {
                        const chOpen = isExpanded(ch.id);
                        const chActive = selected.level === 'CHAPTER' && selected.chapterId === ch.id;
                        const chTag = nodeTags.chapterTags.get(ch.id);
                        return (
                          <div key={ch.id} className="em-tree-branch em-tree-indent">
                            <div className="em-tree-row">
                              {ch.lessons.length > 0 ? (
                                <button
                                  type="button"
                                  className="em-tree-chevron"
                                  aria-label={chOpen ? `Thu gọn ${ch.title}` : `Mở rộng ${ch.title}`}
                                  aria-expanded={chOpen}
                                  onClick={() => toggleExpand(ch.id)}
                                >
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                    {chOpen ? <path d="m6 9 6 6 6-6" /> : <path d="m9 6 6 6-6 6" />}
                                  </svg>
                                </button>
                              ) : (
                                <span className="em-tree-spacer" />
                              )}
                              <button
                                type="button"
                                className={`em-tree-item ${chActive ? 'is-active' : ''}`}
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
                                <span className="em-tree-item__content">
                                  {chTag && <span className="em-tree-tag em-tree-tag--chapter">{chTag}</span>}
                                  <span className="em-tree-item__name">{ch.title}</span>
                                </span>
                                <span className="em-tree-count">{getCount(ch)}</span>
                              </button>
                            </div>

                            {chOpen &&
                              ch.lessons.map((l) => {
                                const lActive = selected.level === 'LESSON' && selected.lessonId === l.id;
                                const lTag = nodeTags.lessonTags.get(l.id);
                                return (
                                  <div key={l.id} className="em-tree-indent-leaf">
                                    <button
                                      type="button"
                                      className={`em-tree-item ${lActive ? 'is-active' : ''}`}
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
                                      <span className="em-tree-item__content">
                                        {lTag && <span className="em-tree-tag em-tree-tag--lesson">{lTag}</span>}
                                        <span className="em-tree-item__name">{l.title}</span>
                                      </span>
                                      <span className="em-tree-count">{getCount(l)}</span>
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

            return (
              <div key={crs.id} className="em-tree-branch">
                {showCourseHeader && (
                  <div className="em-tree-row">
                    <button
                      type="button"
                      className="em-tree-chevron"
                      aria-label={crsOpen ? `Thu gọn ${crs.title}` : `Mở rộng ${crs.title}`}
                      aria-expanded={crsOpen}
                      onClick={() => toggleExpand(crs.id)}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        {crsOpen ? <path d="m6 9 6 6 6-6" /> : <path d="m9 6 6 6-6 6" />}
                      </svg>
                    </button>
                    <button
                      type="button"
                      className={`em-tree-item ${crsActive ? 'is-active' : ''}`}
                      onClick={() =>
                        selectAndClose({ level: 'COURSE', courseId: crs.id, title: crs.title, canEdit: crs.can_edit })
                      }
                    >
                      <span className="em-tree-item__name">
                        <strong className="t-nowrap">{crs.code}</strong> · {crs.title}
                      </span>
                      <span className="em-tree-count">{getCount(crs)}</span>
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
