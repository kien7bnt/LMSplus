import React, { useMemo, useState } from 'react';
import type { BankTreeCourse } from '../../../api';
import { IconLayers } from '../../../components/Icons';
import { Field, UiSelect } from '../../../ui';
import type { LeafLessonOption, SimpleCourseOption } from '../BankWorkflowAndSharingPanels';

export type { LeafLessonOption };

export interface CurriculumLocationValue {
  courseId: string;
  topicId: string;
  chapterId: string;
  lessonId: string;
}

export interface CurriculumLocationCardProps {
  courses: SimpleCourseOption[];
  treeCourses?: BankTreeCourse[];
  lessonOptions?: LeafLessonOption[];
  courseId: string;
  topicId?: string;
  chapterId?: string;
  lessonId?: string;
  /** Ẩn select Môn học khi đang ở trong chi tiết môn học hoặc khi sửa bản ghi đã khóa môn. */
  hideCourseSelect?: boolean;
  /** Chỉ gắn ở cấp Môn học (dành cho Ma trận đề thi / Bộ đề thi). */
  courseOnly?: boolean;
  /** Bắt buộc chọn đến Bài học (nút lá). */
  requireLesson?: boolean;
  /** Hiển thị select Bài học (mặc định true khi !courseOnly). */
  showLessonSelect?: boolean;
  /** Khóa không cho đổi vị trí. */
  locked?: boolean;
  /** Mặc định mở sẵn phần chọn vị trí. */
  defaultExpanded?: boolean;
  eyebrow?: string;
  onChange: (next: CurriculumLocationValue) => void;
}

export const CurriculumLocationCard: React.FC<CurriculumLocationCardProps> = ({
  courses,
  treeCourses = [],
  lessonOptions = [],
  courseId,
  topicId = '',
  chapterId = '',
  lessonId = '',
  hideCourseSelect = false,
  courseOnly = false,
  requireLesson = false,
  showLessonSelect = true,
  locked = false,
  defaultExpanded,
  eyebrow = 'VỊ TRÍ GẮN TRONG ĐỀ CƯƠNG MÔN HỌC',
  onChange,
}) => {
  const needsInitialSelection = requireLesson ? !lessonId : !courseId;
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded ?? needsInitialSelection);

  const allowLesson = !courseOnly && showLessonSelect;
  const canToggle = !locked && !(courseOnly && hideCourseSelect);
  const showPicker = canToggle && expanded;

  const activeCourse = useMemo(
    () =>
      courses.find((c) => c.id === courseId) ||
      treeCourses.find((c) => c.id === courseId) ||
      null,
    [courses, treeCourses, courseId]
  );

  const activeTreeCourse = useMemo(
    () => treeCourses.find((c) => c.id === courseId) || null,
    [treeCourses, courseId]
  );

  const courseLessons = useMemo(
    () => lessonOptions.filter((l) => l.courseId === courseId),
    [lessonOptions, courseId]
  );

  const topics = useMemo(() => {
    if (activeTreeCourse?.topics?.length) {
      return activeTreeCourse.topics
        .filter((tp) => tp.id !== '__unassigned__')
        .map((tp) => ({ id: tp.id, title: tp.title }));
    }
    const map = new Map<string, string>();
    for (const l of courseLessons) {
      if (l.topicId && !map.has(l.topicId)) map.set(l.topicId, l.topicTitle || '');
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [activeTreeCourse, courseLessons]);

  const chapters = useMemo(() => {
    if (activeTreeCourse?.topics?.length) {
      const sourceTopics = topicId
        ? activeTreeCourse.topics.filter((tp) => tp.id === topicId)
        : activeTreeCourse.topics;
      const out: Array<{ id: string; title: string; topicId: string }> = [];
      for (const tp of sourceTopics) {
        const cleanTopicId = tp.id === '__unassigned__' ? '' : tp.id;
        for (const ch of tp.chapters || []) {
          out.push({ id: ch.id, title: ch.title, topicId: cleanTopicId });
        }
      }
      return out;
    }
    const map = new Map<string, { id: string; title: string; topicId: string }>();
    for (const l of courseLessons) {
      if (topicId && l.topicId !== topicId) continue;
      if (!l.chapterId || map.has(l.chapterId)) continue;
      map.set(l.chapterId, { id: l.chapterId, title: l.chapterTitle, topicId: l.topicId || '' });
    }
    return Array.from(map.values());
  }, [activeTreeCourse, courseLessons, topicId]);

  const filteredLessons = useMemo(() => {
    if (!allowLesson) return [];
    let list = courseLessons;
    if (topicId) list = list.filter((l) => l.topicId === topicId);
    if (chapterId) list = list.filter((l) => l.chapterId === chapterId);
    if (list.length > 0 || !activeTreeCourse) return list;

    const out: LeafLessonOption[] = [];
    const sourceTopics = topicId
      ? activeTreeCourse.topics.filter((tp) => tp.id === topicId)
      : activeTreeCourse.topics;
    for (const tp of sourceTopics) {
      const cleanTopicId = tp.id === '__unassigned__' ? '' : tp.id;
      for (const ch of tp.chapters || []) {
        if (chapterId && ch.id !== chapterId) continue;
        for (const ls of ch.lessons || []) {
          out.push({
            courseId: activeTreeCourse.id,
            courseCode: activeTreeCourse.code,
            courseTitle: activeTreeCourse.title,
            topicId: cleanTopicId,
            topicTitle: tp.title || '',
            chapterId: ch.id,
            chapterTitle: ch.title || '',
            lessonId: ls.id,
            lessonTitle: ls.title || '',
          });
        }
      }
    }
    return out;
  }, [allowLesson, courseLessons, topicId, chapterId, activeTreeCourse]);

  const activeLessonObj = useMemo(() => {
    if (!lessonId) return null;
    const fromFlat = lessonOptions.find((l) => l.lessonId === lessonId);
    if (fromFlat) return fromFlat;
    for (const tp of activeTreeCourse?.topics || []) {
      for (const ch of tp.chapters || []) {
        const found = (ch.lessons || []).find((ls) => ls.id === lessonId);
        if (found) {
          return {
            courseId: activeTreeCourse!.id,
            courseCode: activeTreeCourse!.code,
            courseTitle: activeTreeCourse!.title,
            topicId: tp.id === '__unassigned__' ? '' : tp.id,
            topicTitle: tp.title || '',
            chapterId: ch.id,
            chapterTitle: ch.title || '',
            lessonId: found.id,
            lessonTitle: found.title || '',
          };
        }
      }
    }
    return null;
  }, [lessonId, lessonOptions, activeTreeCourse]);

  const resolvedTopicTitle = useMemo(() => {
    if (activeLessonObj?.topicTitle) return activeLessonObj.topicTitle;
    const tid = topicId || chapters.find((c) => c.id === chapterId)?.topicId || '';
    return topics.find((t) => t.id === tid)?.title || '';
  }, [activeLessonObj, topicId, chapterId, chapters, topics]);

  const resolvedChapterTitle = useMemo(() => {
    if (activeLessonObj?.chapterTitle) return activeLessonObj.chapterTitle;
    return chapters.find((c) => c.id === chapterId)?.title || '';
  }, [activeLessonObj, chapterId, chapters]);

  const summaryParts = useMemo(() => {
    const parts: string[] = [];
    if (activeCourse) parts.push(`${activeCourse.code} — ${activeCourse.title}`);
    if (!courseOnly) {
      if (resolvedTopicTitle) parts.push(resolvedTopicTitle);
      if (resolvedChapterTitle) parts.push(resolvedChapterTitle);
      if (activeLessonObj?.lessonTitle) parts.push(activeLessonObj.lessonTitle);
    }
    return parts;
  }, [activeCourse, courseOnly, resolvedTopicTitle, resolvedChapterTitle, activeLessonObj]);

  const handleCourseChange = (nextCid: string) => {
    if (!nextCid) {
      onChange({ courseId: '', topicId: '', chapterId: '', lessonId: '' });
      return;
    }
    if (requireLesson) {
      const firstLesson = lessonOptions.find((l) => l.courseId === nextCid);
      if (firstLesson) {
        onChange({
          courseId: nextCid,
          topicId: firstLesson.topicId || '',
          chapterId: firstLesson.chapterId || '',
          lessonId: firstLesson.lessonId,
        });
        return;
      }
    }
    onChange({ courseId: nextCid, topicId: '', chapterId: '', lessonId: '' });
  };

  const handleTopicChange = (nextTid: string) => {
    if (requireLesson) {
      const firstLesson = courseLessons.find((l) => !nextTid || l.topicId === nextTid);
      if (firstLesson) {
        onChange({
          courseId,
          topicId: nextTid || firstLesson.topicId || '',
          chapterId: firstLesson.chapterId || '',
          lessonId: firstLesson.lessonId,
        });
        return;
      }
    }
    onChange({ courseId, topicId: nextTid, chapterId: '', lessonId: '' });
  };

  const handleChapterChange = (nextChId: string) => {
    const matchedCh = chapters.find((c) => c.id === nextChId);
    const nextTid = matchedCh?.topicId || topicId;
    if (requireLesson) {
      const firstLesson = courseLessons.find((l) => l.chapterId === nextChId);
      if (firstLesson) {
        onChange({
          courseId,
          topicId: nextTid || firstLesson.topicId || '',
          chapterId: nextChId,
          lessonId: firstLesson.lessonId,
        });
        return;
      }
    }
    onChange({ courseId, topicId: nextTid, chapterId: nextChId, lessonId: '' });
  };

  const handleLessonChange = (nextLid: string) => {
    if (!nextLid) {
      onChange({ courseId, topicId, chapterId, lessonId: '' });
      return;
    }
    const found = filteredLessons.find((l) => l.lessonId === nextLid) || lessonOptions.find((l) => l.lessonId === nextLid);
    if (found) {
      onChange({
        courseId: found.courseId,
        topicId: found.topicId || '',
        chapterId: found.chapterId || '',
        lessonId: found.lessonId,
      });
    } else {
      onChange({ courseId, topicId, chapterId, lessonId: nextLid });
    }
  };

  return (
    <div className="qd-location-card t-field--wide" style={{ gridColumn: '1 / -1' }}>
      <div className="qd-location-card__head">
        <div className="qd-location-card__info">
          <span className="qd-location-card__icon" aria-hidden="true">
            <IconLayers size={15} />
          </span>
          <div className="qd-location-card__texts">
            <span className="qd-location-card__eyebrow">{eyebrow}</span>
            <strong className="qd-location-card__path">
              {summaryParts.length > 0 ? summaryParts.join(' → ') : 'Chưa chọn vị trí trong đề cương'}
            </strong>
          </div>
        </div>
        {canToggle && (
          <button
            type="button"
            className="em-qact-btn"
            onClick={() => setExpanded((v) => !v)}
          >
            {showPicker ? 'Thu gọn' : 'Thay đổi vị trí'}
          </button>
        )}
      </div>

      {showPicker && (
        <div className="qd-location-card__grid">
          {!hideCourseSelect && (
            <Field label="Môn học" required>
              <UiSelect
                className="t-input t-input--sm"
                aria-label="Chọn môn học"
                value={courseId}
                onChange={(e) => handleCourseChange(e.target.value)}
              >
                <option value="">-- Chọn môn học --</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </UiSelect>
            </Field>
          )}

          {!courseOnly && (
            <>
              {topics.length > 0 && (
                <Field label="Chủ đề">
                  <UiSelect
                    className="t-input t-input--sm"
                    aria-label="Chọn chủ đề"
                    value={topicId}
                    disabled={!courseId}
                    onChange={(e) => handleTopicChange(e.target.value)}
                  >
                    <option value="">{requireLesson ? '-- Chọn chủ đề --' : '-- Tất cả chủ đề --'}</option>
                    {topics.map((tp) => (
                      <option key={tp.id} value={tp.id}>
                        {tp.title}
                      </option>
                    ))}
                  </UiSelect>
                </Field>
              )}

              <Field label="Chương">
                <UiSelect
                  className="t-input t-input--sm"
                  aria-label="Chọn chương"
                  value={chapterId}
                  disabled={!courseId}
                  onChange={(e) => handleChapterChange(e.target.value)}
                >
                  <option value="">
                    {requireLesson ? '-- Chọn chương --' : '-- Cấp môn học / Không chọn chương --'}
                  </option>
                  {chapters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.title}
                    </option>
                  ))}
                </UiSelect>
              </Field>

              {allowLesson && (
                <Field label="Bài học" required={requireLesson}>
                  <UiSelect
                    className="t-input t-input--sm"
                    aria-label="Chọn bài học"
                    value={lessonId}
                    disabled={!courseId}
                    onChange={(e) => handleLessonChange(e.target.value)}
                    required={requireLesson}
                  >
                    <option value="">
                      {requireLesson ? '-- Chọn bài học --' : '-- Toàn môn / Theo chương --'}
                    </option>
                    {filteredLessons.map((ls) => (
                      <option key={ls.lessonId} value={ls.lessonId}>
                        {ls.lessonTitle}
                      </option>
                    ))}
                  </UiSelect>
                </Field>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
