/**
 * LMSPLUS — Bộ thiết kế tạo & chỉnh sửa Câu hỏi 8 dạng (tham khảo EDUcoremate).
 * Bước 1: Lưới 8 thẻ chọn loại câu hỏi (4×2).
 * Bước 2: Biểu mẫu chi tiết theo từng dạng + Đề cương + Độ khó + Media + Giải thích.
 * Bước 3: Xem trước tương tác chế độ học viên + Quay lại Đổi loại.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  BankQuestionRow,
  BankScope,
  BankTreeCourse,
  QuestionDifficulty,
  QuestionType,
  masterApi,
} from '../api';
import type { SimpleCourseOption } from '../pages/banks/BankWorkflowAndSharingPanels';
import { Btn, Field, Modal, Tone, UiSelect, errMsg, useToast } from '../ui';
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconCheckSquare,
  IconChevronDown,
  IconChevronRight,
  IconCircleDot,
  IconEye,
  IconFile,
  IconLayers,
  IconLink,
  IconListChecks,
  IconPlus,
  IconShuffle,
  IconTextCursor,
  IconTrash,
} from './Icons';
import { LatexInputControl } from './LatexSupport';
import { QuestionMediaControl } from './QuestionMediaControl';
import { OutcomeMultiSelectField } from './OutcomeHelpers';
import {
  EMPTY_KNOWLEDGE_MAPPING,
  KnowledgeMappingFields,
  KnowledgeMappingValue,
} from './KnowledgeMappingFields';
import {
  QuestionDraft,
  QuestionStudentPreview,
  SingleQuestionEditorBody,
  createEmptyQuestionDraft,
  draftFromQuestionSpec,
  serializeQuestionDraft,
  validateQuestionDraft,
} from './QuestionSubEditors';

export interface DesignerLessonOption {
  lessonId: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  topicId?: string;
  topicTitle?: string;
  chapterId: string;
  chapterTitle: string;
  lessonTitle: string;
  label?: string;
}

interface TypeCardDef {
  type: QuestionType;
  label: string;
  desc: string;
  icon: React.FC<{ size?: number; className?: string }>;
}

const QUESTION_TYPE_CARDS: TypeCardDef[] = [
  {
    type: 'SINGLE_CHOICE',
    label: 'Trắc nghiệm đơn',
    desc: 'Chỉ 1 đáp án đúng duy nhất',
    icon: IconListChecks,
  },
  {
    type: 'MULTIPLE_CHOICE',
    label: 'Nhiều lựa chọn',
    desc: 'Có nhiều đáp án đúng',
    icon: IconCheckSquare,
  },
  {
    type: 'TRUE_FALSE',
    label: 'Đúng / Sai',
    desc: 'Chọn mệnh đề Đúng (True) hoặc Sai (False)',
    icon: IconCircleDot,
  },
  {
    type: 'ORDERING',
    label: 'Sắp xếp từ / câu',
    desc: 'Sắp xếp các từ / cụm từ thành câu đúng',
    icon: IconShuffle,
  },
  {
    type: 'QUESTION_GROUP',
    label: 'Câu hỏi chùm',
    desc: 'Chung đoạn văn, ngữ cảnh, audio, hình ảnh',
    icon: IconLayers,
  },
  {
    type: 'SHORT_ANSWER',
    label: 'Tự luận',
    desc: 'Giáo viên chấm điểm theo thang điểm',
    icon: IconFile,
  },
  {
    type: 'MATCHING',
    label: 'Ghép đôi',
    desc: 'Kéo nối các cặp tương ứng',
    icon: IconLink,
  },
  {
    type: 'FILL_BLANK',
    label: 'Điền khuyết',
    desc: 'Điền từ vào chỗ trống',
    icon: IconTextCursor,
  },
];

const CHILD_TYPE_OPTIONS = QUESTION_TYPE_CARDS.filter((c) => c.type !== 'QUESTION_GROUP');

const DIFFICULTY_CHOICES: Array<{ value: QuestionDifficulty; label: string }> = [
  { value: 'EASY', label: 'Dễ' },
  { value: 'MEDIUM', label: 'Trung bình' },
  { value: 'HARD', label: 'Khó' },
  { value: 'VERY_HARD', label: 'Rất khó' },
];

export interface QuestionDesignerModalProps {
  bankScope: BankScope;
  courses: SimpleCourseOption[];
  treeCourses: BankTreeCourse[];
  lessonOptions: DesignerLessonOption[];
  defaultCourseId?: string;
  defaultTopicId?: string;
  defaultChapterId?: string;
  defaultLessonId?: string;
  existing?: BankQuestionRow | null;
  onClose: () => void;
  onSaved: (saved: BankQuestionRow, wasEdit: boolean) => void;
}

export const QuestionDesignerModal: React.FC<QuestionDesignerModalProps> = ({
  bankScope,
  courses,
  treeCourses,
  lessonOptions,
  defaultCourseId = '',
  defaultTopicId = '',
  defaultChapterId = '',
  defaultLessonId = '',
  existing,
  onClose,
  onSaved,
}) => {
  const toast = useToast();
  const isEdit = Boolean(existing);

  const [step, setStep] = useState<'type' | 'form' | 'preview'>(isEdit ? 'form' : 'type');
  const [draft, setDraft] = useState<QuestionDraft>(() =>
    existing ? draftFromQuestionSpec(existing) : createEmptyQuestionDraft('SINGLE_CHOICE')
  );

  // Vị trí cây Đề cương (Môn -> Chủ đề/Chương -> Bài học)
  const initialLessonMatch = useMemo(() => {
    const lid = existing?.lesson_id || defaultLessonId;
    return lid ? lessonOptions.find((o) => o.lessonId === lid) || null : null;
  }, [existing?.lesson_id, defaultLessonId, lessonOptions]);

  const initialCourseId =
    existing?.course_id ||
    initialLessonMatch?.courseId ||
    defaultCourseId ||
    courses[0]?.id ||
    treeCourses[0]?.id ||
    '';

  const [courseId, setCourseId] = useState<string>(initialCourseId);
  const [outcomeIds, setOutcomeIds] = useState<string[]>(() =>
    existing?.outcome_ids?.length
      ? existing.outcome_ids
      : existing?.clo_id
        ? [existing.clo_id]
        : []
  );
  const [topicId, setTopicId] = useState<string>(existing?.topic_id || initialLessonMatch?.topicId || defaultTopicId || '');
  const [chapterId, setChapterId] = useState<string>(existing?.chapter_id || initialLessonMatch?.chapterId || defaultChapterId || '');
  const [lessonId, setLessonId] = useState<string>(existing?.lesson_id || initialLessonMatch?.lessonId || '');
  const [showLocationPicker, setShowLocationPicker] = useState<boolean>(
    bankScope === 'TEACHING_BANK' ? !Boolean(existing?.lesson_id || initialLessonMatch?.lessonId) : !Boolean(initialCourseId)
  );

  // Metadata
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>(existing?.difficulty || 'MEDIUM');
  const [tagsText, setTagsText] = useState<string>((existing?.tags || []).join(', '));
  const [liEffectiveConfig, setLiEffectiveConfig] = useState<import('../api').LiEffectiveConfigResult | null>(null);
  const [parentLiMap, setParentLiMap] = useState<KnowledgeMappingValue>(EMPTY_KNOWLEDGE_MAPPING);
  const [childLiMaps, setChildLiMaps] = useState<Record<string, KnowledgeMappingValue>>({});
  const [hadExistingLiMap, setHadExistingLiMap] = useState(false);

  useEffect(() => {
    let active = true;
    if (!courseId) {
      setLiEffectiveConfig(null);
      return;
    }
    masterApi
      .getEffectiveLiConfig({ course_id: courseId })
      .then((cfg) => {
        if (active) setLiEffectiveConfig(cfg);
      })
      .catch(() => {
        if (active) setLiEffectiveConfig(null);
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  useEffect(() => {
    let active = true;
    if (!existing?.id) return;
    masterApi
      .getQuestionKnowledgeMapping(existing.id)
      .then((res) => {
        if (!active) return;
        if (res.parent_mapping) {
          setParentLiMap({
            primary_kc_id: res.parent_mapping.primary_kc_id || '',
            related_kc_ids: res.parent_mapping.related_kc_ids || [],
            dimensions: res.parent_mapping.dimensions || {},
          });
          setHadExistingLiMap(true);
        }
        const nextChildren: Record<string, KnowledgeMappingValue> = {};
        for (const [cid, cm] of Object.entries(res.child_mappings || {})) {
          nextChildren[cid] = {
            primary_kc_id: cm.primary_kc_id || '',
            related_kc_ids: cm.related_kc_ids || [],
            dimensions: cm.dimensions || {},
          };
        }
        if (Object.keys(nextChildren).length > 0) {
          setChildLiMaps(nextChildren);
          setHadExistingLiMap(true);
        }
      })
      .catch(() => { /* ignore when LI disabled */ });
    return () => {
      active = false;
    };
  }, [existing?.id]);

  // Question Group tabs & collapsed state
  const [groupTab, setGroupTab] = useState<'context' | 'children'>('context');
  const [collapsedChildren, setCollapsedChildren] = useState<Record<string, boolean>>({});

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Mặc định chọn bài học lá đầu tiên khi ở Kho Giảng dạy nếu chưa có lessonId
  useEffect(() => {
    if (!isEdit && bankScope === 'TEACHING_BANK' && !lessonId) {
      const firstInCourse =
        lessonOptions.find((l) => (!courseId || l.courseId === courseId)) || lessonOptions[0];
      if (firstInCourse) {
        setCourseId(firstInCourse.courseId);
        setTopicId(firstInCourse.topicId || '');
        setChapterId(firstInCourse.chapterId);
        setLessonId(firstInCourse.lessonId);
      }
    }
  }, [isEdit, bankScope, lessonId, courseId, lessonOptions]);

  const activeTreeCourse = useMemo(
    () => treeCourses.find((c) => c.id === courseId) || null,
    [treeCourses, courseId]
  );

  const courseLessons = useMemo(
    () => lessonOptions.filter((l) => !courseId || l.courseId === courseId),
    [lessonOptions, courseId]
  );

  const chapterChoices = useMemo(() => {
    if (!activeTreeCourse) {
      const map = new Map<string, { id: string; title: string; topicId: string }>();
      for (const l of courseLessons) {
        if (!map.has(l.chapterId)) {
          map.set(l.chapterId, { id: l.chapterId, title: l.chapterTitle, topicId: l.topicId || '' });
        }
      }
      return Array.from(map.values());
    }
    const out: Array<{ id: string; title: string; topicId: string }> = [];
    for (const tp of activeTreeCourse.topics || []) {
      for (const ch of tp.chapters || []) {
        out.push({
          id: ch.id,
          title: tp.title ? `${tp.title} › ${ch.title}` : ch.title,
          topicId: tp.id === '__unassigned__' ? '' : tp.id,
        });
      }
    }
    return out;
  }, [activeTreeCourse, courseLessons]);

  const filteredLessons = useMemo(() => {
    if (!chapterId) return courseLessons;
    return courseLessons.filter((l) => l.chapterId === chapterId);
  }, [courseLessons, chapterId]);

  const selectedCourseObj = courses.find((c) => c.id === courseId) || activeTreeCourse;
  const selectedLessonObj = lessonOptions.find((l) => l.lessonId === lessonId);
  const selectedChapterObj = chapterChoices.find((c) => c.id === chapterId);

  const locationSummaryText = useMemo(() => {
    if (!selectedCourseObj) return 'Chưa chọn môn học (khuyến nghị chọn môn học bên dưới)';
    const courseLabel = `${selectedCourseObj.code} — ${selectedCourseObj.title}`;
    if (selectedLessonObj) {
      return `${courseLabel} › ${selectedLessonObj.chapterTitle} › ${selectedLessonObj.lessonTitle}`;
    }
    if (selectedChapterObj) {
      return `${courseLabel} › ${selectedChapterObj.title}`;
    }
    return `${courseLabel} (Câu hỏi cấp Môn học)`;
  }, [selectedCourseObj, selectedLessonObj, selectedChapterObj]);

  const activeTypeMeta =
    QUESTION_TYPE_CARDS.find((c) => c.type === draft.question_type) || QUESTION_TYPE_CARDS[0];
  const ActiveIcon = activeTypeMeta.icon;

  const handleSelectType = (nextType: QuestionType) => {
    if (nextType === draft.question_type) {
      setStep('form');
      return;
    }
    const fresh = createEmptyQuestionDraft(nextType);
    // Giữ lại đề bài & giải thích nếu chuyển giữa các dạng tương thích
    if (
      nextType !== 'QUESTION_GROUP' &&
      draft.question_type !== 'QUESTION_GROUP' &&
      draft.prompt.trim()
    ) {
      fresh.prompt = draft.prompt;
    }
    fresh.explanation = draft.explanation;
    fresh.media_url = draft.media_url;
    fresh.media_type = draft.media_type;
    if (nextType === 'SHORT_ANSWER') {
      fresh.points = 2;
    } else if (draft.points > 0 && draft.question_type !== 'SHORT_ANSWER') {
      fresh.points = draft.points;
    }
    setDraft(fresh);
    setGroupTab('context');
    setErr(null);
    setStep('form');
  };

  const handleChildTypeChange = (childIdx: number, nextType: QuestionType) => {
    const old = draft.child_questions[childIdx];
    const replacement = createEmptyQuestionDraft(nextType, childIdx + 1);
    replacement.id = old.id;
    replacement.prompt = old.prompt;
    replacement.points = nextType === 'SHORT_ANSWER' ? 2 : old.points || 1;
    replacement.explanation = old.explanation;
    replacement.media_url = old.media_url;
    replacement.media_type = old.media_type;
    replacement.media_items = old.media_items || [];
    setDraft((prev) => ({
      ...prev,
      child_questions: prev.child_questions.map((cq, i) => (i === childIdx ? replacement : cq)),
    }));
  };

  const moveChildQuestion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.child_questions.length) return;
    setDraft((prev) => {
      const next = [...prev.child_questions];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, child_questions: next };
    });
  };

  const groupTotalPoints = useMemo(
    () =>
      Math.round(
        draft.child_questions.reduce((sum, cq) => sum + (Number(cq.points) || 1), 0) * 100
      ) / 100,
    [draft.child_questions]
  );

  const handleSave = async () => {
    setErr(null);
    if (!courseId) {
      setErr('Vui lòng chọn Môn học trước khi lưu.');
      setShowLocationPicker(true);
      return;
    }
    if (bankScope === 'TEACHING_BANK' && !lessonId) {
      setErr('Kho Giảng dạy yêu cầu chọn Bài học đích (nút lá) để gắn câu hỏi.');
      setShowLocationPicker(true);
      return;
    }
    const validationErr = validateQuestionDraft(draft);
    if (validationErr) {
      setErr(validationErr);
      return;
    }

    setBusy(true);
    try {
      const specPayload = serializeQuestionDraft(draft);
      const tags = tagsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);

      const fullPayload: Record<string, unknown> = {
        ...specPayload,
        bank_scope: bankScope,
        course_id: courseId,
        topic_id: topicId || undefined,
        chapter_id: chapterId || undefined,
        lesson_id: lessonId || undefined,
        node_level: lessonId ? 'LESSON' : undefined,
        is_independent: bankScope === 'EXAM_BANK' && !lessonId,
        difficulty,
        tags,
        outcome_ids: outcomeIds,
      };

      const saved = existing
        ? await masterApi.updateQuestionBankItem(existing.id, fullPayload)
        : await masterApi.createQuestionBankItem(fullPayload);

      if (liEffectiveConfig?.enabled) {
        if (draft.question_type === 'QUESTION_GROUP') {
          const childrenPayload: Record<string, { primary_kc_id: string | null; related_kc_ids: string[]; dimensions: Record<string, string | string[]> }> = {};
          let hasAnyChildMap = false;
          draft.child_questions.forEach((cq, idx) => {
            const m = childLiMaps[cq.id];
            const savedChildId = saved.child_questions?.[idx]?.id || cq.id;
            if (m && (m.primary_kc_id || hadExistingLiMap)) {
              hasAnyChildMap = true;
              childrenPayload[savedChildId] = {
                primary_kc_id: m.primary_kc_id || null,
                related_kc_ids: m.related_kc_ids || [],
                dimensions: m.dimensions || {},
              };
            }
          });
          if (hasAnyChildMap) {
            try {
              await masterApi.saveQuestionKnowledgeMapping(saved.id, { children: childrenPayload });
            } catch (mapErr) {
              toast({ tone: 'error', title: 'Đã lưu câu hỏi nhưng chưa lưu được ánh xạ câu con', detail: errMsg(mapErr) });
            }
          }
        } else if (parentLiMap.primary_kc_id || hadExistingLiMap) {
          try {
            await masterApi.saveQuestionKnowledgeMapping(saved.id, {
              primary_kc_id: parentLiMap.primary_kc_id || null,
              related_kc_ids: parentLiMap.related_kc_ids || [],
              dimensions: parentLiMap.dimensions || {},
            });
          } catch (mapErr) {
            toast({ tone: 'error', title: 'Đã lưu câu hỏi nhưng chưa lưu được ánh xạ kiến thức', detail: errMsg(mapErr) });
          }
        }
      }

      onSaved(saved, Boolean(existing));
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setBusy(false);
    }
  };

  const modalTitle =
    step === 'type'
      ? 'Chọn loại câu hỏi'
      : step === 'preview'
        ? `Xem trước câu hỏi · ${activeTypeMeta.label}`
        : `${isEdit ? 'Chỉnh sửa câu hỏi' : 'Tạo câu hỏi mới'} · ${activeTypeMeta.label}`;

  return (
    <Modal
      title={modalTitle}
      onClose={onClose}
      width={step === 'type' ? 820 : 940}
      footer={
        step === 'type' ? (
          <Btn variant="ghost" onClick={onClose}>
            Đóng
          </Btn>
        ) : step === 'preview' ? (
          <div className="qd-footer-row">
            <Btn variant="ghost" icon={<IconArrowLeft size={14} />} onClick={() => setStep('form')}>
              Quay lại chỉnh sửa
            </Btn>
            <div className="t-actions">
              <Btn variant="ghost" onClick={onClose} disabled={busy}>
                Hủy
              </Btn>
              <Btn variant="primary" loading={busy} onClick={handleSave}>
                {isEdit ? 'Lưu cập nhật' : 'Xác nhận lưu câu hỏi'}
              </Btn>
            </div>
          </div>
        ) : (
          <div className="qd-footer-row">
            <div>
              {!isEdit && (
                <Btn variant="ghost" icon={<IconArrowLeft size={14} />} onClick={() => setStep('type')}>
                  Đổi loại
                </Btn>
              )}
            </div>
            <div className="t-actions">
              <Btn variant="secondary" icon={<IconEye size={14} />} onClick={() => setStep('preview')}>
                Xem trước
              </Btn>
              <Btn variant="ghost" onClick={onClose} disabled={busy}>
                Hủy
              </Btn>
              <Btn variant="primary" loading={busy} onClick={handleSave}>
                {isEdit ? 'Lưu thay đổi' : 'Lưu câu hỏi'}
              </Btn>
            </div>
          </div>
        )
      }
    >
      {step === 'type' && (
        <div className="qd-type-step">
          <div className="qd-type-grid" role="list" aria-label="Danh sách 8 dạng câu hỏi">
            {QUESTION_TYPE_CARDS.map((card) => {
              const Icon = card.icon;
              const isSelected = draft.question_type === card.type;
              return (
                <button
                  key={card.type}
                  type="button"
                  role="listitem"
                  className={`qd-type-card ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => handleSelectType(card.type)}
                >
                  <span className="qd-type-card__icon" aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  <span className="qd-type-card__title">{card.label}</span>
                  <span className="qd-type-card__desc">{card.desc}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {step === 'preview' && <QuestionStudentPreview draft={draft} />}

      {step === 'form' && (
        <div className="qd-form-root">
          {/* Active type badge + scope indicator */}
          <div className="qd-type-banner">
            <div className="qd-type-banner__left">
              <span className="qd-type-banner__icon" aria-hidden="true">
                <ActiveIcon size={16} />
              </span>
              <div>
                <strong>{activeTypeMeta.label}</strong>
                <span className="t-small t-muted"> — {activeTypeMeta.desc}</span>
              </div>
            </div>
            <Tone tone={bankScope === 'EXAM_BANK' ? 'warning' : 'info'}>
              {bankScope === 'EXAM_BANK' ? 'Kho Đề thi (Bản nháp)' : 'Kho Giảng dạy'}
            </Tone>
          </div>

          {/* Curriculum Location Card (Vị trí gắn trong đề cương) */}
          <div className="qd-location-card">
            <div className="qd-location-card__head">
              <div className="qd-location-card__info">
                <span className="qd-location-card__icon" aria-hidden="true">
                  <IconLayers size={15} />
                </span>
                <div className="qd-location-card__texts">
                  <span className="qd-location-card__eyebrow">VỊ TRÍ GẮN TRONG ĐỀ CƯƠNG MÔN HỌC</span>
                  <strong className="qd-location-card__path">{locationSummaryText}</strong>
                </div>
              </div>
              <button
                type="button"
                className="em-qact-btn"
                onClick={() => setShowLocationPicker((v) => !v)}
              >
                {showLocationPicker ? 'Thu gọn' : 'Thay đổi vị trí'}
              </button>
            </div>

            {showLocationPicker && (
              <div className="qd-location-card__grid">
                <Field label="Môn học" required>
                  <UiSelect
                    className="t-input t-input--sm"
                    value={courseId}
                    disabled={isEdit}
                    onChange={(e) => {
                      const nextCid = e.target.value;
                      setCourseId(nextCid);
                      setOutcomeIds([]);
                      setTopicId('');
                      setChapterId('');
                      const firstLesson = lessonOptions.find((l) => l.courseId === nextCid);
                      if (bankScope === 'TEACHING_BANK' && firstLesson) {
                        setTopicId(firstLesson.topicId || '');
                        setChapterId(firstLesson.chapterId);
                        setLessonId(firstLesson.lessonId);
                      } else {
                        setLessonId('');
                      }
                    }}
                  >
                    <option value="">-- Chọn môn học --</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.title}
                      </option>
                    ))}
                  </UiSelect>
                </Field>

                <Field label="Chương / Chủ đề">
                  <UiSelect
                    className="t-input t-input--sm"
                    value={chapterId}
                    disabled={!courseId}
                    onChange={(e) => {
                      const nextChId = e.target.value;
                      const chObj = chapterChoices.find((c) => c.id === nextChId);
                      setChapterId(nextChId);
                      setTopicId(chObj?.topicId || '');
                      const firstInCh = lessonOptions.find(
                        (l) => l.courseId === courseId && l.chapterId === nextChId
                      );
                      if (bankScope === 'TEACHING_BANK') {
                        setLessonId(firstInCh?.lessonId || '');
                      } else {
                        setLessonId('');
                      }
                    }}
                  >
                    <option value="">-- Cấp môn học / Chưa chọn chương --</option>
                    {chapterChoices.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.title}
                      </option>
                    ))}
                  </UiSelect>
                </Field>

                <Field label="Bài học (nút lá)" required={bankScope === 'TEACHING_BANK'}>
                  <UiSelect
                    className="t-input t-input--sm"
                    value={lessonId}
                    disabled={!courseId}
                    onChange={(e) => {
                      const nextLid = e.target.value;
                      setLessonId(nextLid);
                      const lObj = lessonOptions.find((l) => l.lessonId === nextLid);
                      if (lObj) {
                        setChapterId(lObj.chapterId);
                        setTopicId(lObj.topicId || '');
                      }
                    }}
                  >
                    <option value="">
                      {bankScope === 'EXAM_BANK' ? '-- Toàn môn / Theo chương --' : '-- Chọn bài học --'}
                    </option>
                    {filteredLessons.map((l) => (
                      <option key={l.lessonId} value={l.lessonId}>
                        {l.chapterTitle} › {l.lessonTitle}
                      </option>
                    ))}
                  </UiSelect>
                </Field>
              </div>
            )}
          </div>

          {/* =================================================================
           * CHẾ ĐỘ CÂU HỎI CHÙM (Ngữ cảnh + Media + Danh sách câu con)
           * ================================================================= */}
          {draft.question_type === 'QUESTION_GROUP' ? (
            <div className="qd-group-workspace">
              <div className="bento-segmented" role="tablist" aria-label="Các phần của Câu hỏi chùm">
                <button
                  type="button"
                  role="tab"
                  aria-selected={groupTab === 'context'}
                  className={`bento-seg-btn ${groupTab === 'context' ? 'is-active' : ''}`}
                  onClick={() => setGroupTab('context')}
                >
                  1. Ngữ cảnh &amp; Media dùng chung
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={groupTab === 'children'}
                  className={`bento-seg-btn ${groupTab === 'children' ? 'is-active' : ''}`}
                  onClick={() => setGroupTab('children')}
                >
                  2. Danh sách câu hỏi con ({draft.child_questions.length}) · {groupTotalPoints}đ
                </button>
              </div>

              {groupTab === 'context' ? (
                <div className="qd-editor-stack">
                  <Field label="Tiêu đề chùm câu hỏi (tùy chọn)">
                    <input
                      type="text"
                      className="t-input t-input--sm"
                      value={draft.group_title}
                      onChange={(e) => setDraft((p) => ({ ...p, group_title: e.target.value }))}
                      placeholder="VD: Bài đọc hiểu Tiếng Anh — Chủ đề Công nghệ giáo dục…"
                    />
                  </Field>

                  <div className="qd-field-block">
                    <label className="t-field__label">
                      Đoạn văn / Ngữ cảnh dùng chung <span aria-hidden="true">*</span>
                    </label>
                    <LatexInputControl
                      as="textarea"
                      rows={5}
                      value={draft.prompt}
                      onChange={(val) => setDraft((p) => ({ ...p, prompt: val }))}
                      placeholder="Nhập đoạn văn đọc hiểu, tình huống lâm sàng, biểu đồ hoặc yêu cầu chung cho nhóm câu hỏi con…"
                    />
                  </div>

                  <QuestionMediaControl
                    courseId={courseId}
                    label="Media dùng chung cho chùm (Hình ảnh / Audio nghe / Video)"
                    allowedTypes={['image', 'audio', 'video']}
                    url={draft.media_url}
                    mediaType={draft.media_type}
                    items={draft.media_items}
                    multiple
                    onChange={(url, mediaType) => setDraft((p) => ({ ...p, media_url: url, media_type: mediaType }))}
                    onItemsChange={(mediaItems) =>
                      setDraft((p) => ({
                        ...p,
                        media_items: mediaItems,
                        media_url: mediaItems[0]?.url || null,
                        media_type: mediaItems[0]?.media_type || 'text',
                      }))
                    }
                  />

                  <div className="qd-group-nextbar">
                    <Btn
                      variant="secondary"
                      icon={<IconArrowRight size={14} />}
                      onClick={() => setGroupTab('children')}
                    >
                      Chuyển sang soạn {draft.child_questions.length} câu hỏi con
                    </Btn>
                  </div>
                </div>
              ) : (
                <div className="qd-group-children-panel">
                  <div className="qd-section-head">
                    <span className="t-small t-muted">
                      Tổng cộng <strong>{draft.child_questions.length}</strong> câu con · Tổng điểm chùm:{' '}
                      <strong className="tabular-nums">{groupTotalPoints}đ</strong>
                    </span>
                    <Btn
                      small
                      variant="primary"
                      icon={<IconPlus size={13} />}
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          child_questions: [
                            ...p.child_questions,
                            createEmptyQuestionDraft('SINGLE_CHOICE', p.child_questions.length + 1),
                          ],
                        }))
                      }
                    >
                      Thêm câu hỏi con
                    </Btn>
                  </div>

                  <div className="qd-child-list">
                    {draft.child_questions.map((cq, idx) => {
                      const isCollapsed = Boolean(collapsedChildren[cq.id]);
                      return (
                        <div key={cq.id} className="qd-child-card">
                          <div className="qd-child-card__head">
                            <button
                              type="button"
                              className="qd-child-card__toggle"
                              onClick={() =>
                                setCollapsedChildren((p) => ({ ...p, [cq.id]: !p[cq.id] }))
                              }
                            >
                              {isCollapsed ? <IconChevronRight size={15} /> : <IconChevronDown size={15} />}
                              <strong>Câu con #{idx + 1}</strong>
                            </button>

                            <UiSelect
                              className="t-input t-input--sm"
                              style={{ maxWidth: 210 }}
                              value={cq.question_type}
                              aria-label={`Dạng câu hỏi con ${idx + 1}`}
                              onChange={(e) => handleChildTypeChange(idx, e.target.value as QuestionType)}
                            >
                              {CHILD_TYPE_OPTIONS.map((opt) => (
                                <option key={opt.type} value={opt.type}>
                                  {opt.label}
                                </option>
                              ))}
                            </UiSelect>

                            <div className="qd-child-card__pts">
                              <input
                                type="number"
                                className="t-input t-input--sm tabular-nums"
                                style={{ width: 68 }}
                                min={0.1}
                                max={100}
                                step={0.25}
                                value={cq.points}
                                aria-label={`Điểm câu con ${idx + 1}`}
                                onChange={(e) => {
                                  const pts = Number(e.target.value) || 0.5;
                                  setDraft((p) => ({
                                    ...p,
                                    child_questions: p.child_questions.map((item, i) =>
                                      i === idx ? { ...item, points: pts } : item
                                    ),
                                  }));
                                }}
                              />
                              <span className="t-small t-muted">đ</span>
                            </div>

                            <div className="t-actions">
                              <button
                                type="button"
                                className="qd-move-btn"
                                disabled={idx === 0}
                                title="Đưa lên trước"
                                onClick={() => moveChildQuestion(idx, -1)}
                              >
                                <IconArrowUp size={12} />
                              </button>
                              <button
                                type="button"
                                className="qd-move-btn"
                                disabled={idx === draft.child_questions.length - 1}
                                title="Đưa xuống sau"
                                onClick={() => moveChildQuestion(idx, 1)}
                              >
                                <IconArrowDown size={12} />
                              </button>
                              {draft.child_questions.length > 1 && (
                                <button
                                  type="button"
                                  className="em-qact-icon em-qact-icon--danger"
                                  title="Xóa câu con"
                                  onClick={() =>
                                    setDraft((p) => ({
                                      ...p,
                                      child_questions: p.child_questions.filter((_, i) => i !== idx),
                                    }))
                                  }
                                >
                                  <IconTrash size={14} />
                                </button>
                              )}
                            </div>
                          </div>

                          {!isCollapsed && (
                            <div className="qd-child-card__body">
                              <SingleQuestionEditorBody
                                draft={cq}
                                courseId={courseId}
                                onChange={(updatedChild) =>
                                  setDraft((p) => ({
                                    ...p,
                                    child_questions: p.child_questions.map((item, i) =>
                                      i === idx ? updatedChild : item
                                    ),
                                  }))
                                }
                                onToast={(title, tone = 'info') => toast({ title, tone })}
                              />
                              <Field label="Giải thích câu con (tùy chọn)">
                                <input
                                  type="text"
                                  className="t-input t-input--sm"
                                  value={cq.explanation}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDraft((p) => ({
                                      ...p,
                                      child_questions: p.child_questions.map((item, i) =>
                                        i === idx ? { ...item, explanation: val } : item
                                      ),
                                    }));
                                  }}
                                  placeholder="Ghi chú giải thích ngắn cho câu con này…"
                                />
                              </Field>
                              {liEffectiveConfig?.enabled && (
                                <KnowledgeMappingFields
                                  compact
                                  courseId={courseId}
                                  lessonId={lessonId}
                                  effectiveConfig={liEffectiveConfig}
                                  title={`Kiến thức & Phân loại câu con #${idx + 1}`}
                                  value={childLiMaps[cq.id] || EMPTY_KNOWLEDGE_MAPPING}
                                  onChange={(next) => setChildLiMaps((prev) => ({ ...prev, [cq.id]: next }))}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <SingleQuestionEditorBody
              draft={draft}
              courseId={courseId}
              onChange={setDraft}
              onToast={(title, tone = 'info') => toast({ title, tone })}
            />
          )}

          {/* Metadata Footer Bar: Điểm + Độ khó (4 mức) + Thẻ */}
          <div className="qd-meta-panel">
            <div className="qd-meta-grid">
              <Field
                label={
                  draft.question_type === 'QUESTION_GROUP'
                    ? 'Tổng điểm chùm câu hỏi'
                    : draft.question_type === 'SHORT_ANSWER'
                      ? 'Điểm câu hỏi Tự luận'
                      : 'Điểm câu hỏi'
                }
                required={draft.question_type === 'SHORT_ANSWER'}
              >
                <input
                  type="number"
                  className="t-input t-input--sm tabular-nums"
                  min={0.1}
                  max={100}
                  step={0.25}
                  disabled={draft.question_type === 'QUESTION_GROUP'}
                  value={draft.question_type === 'QUESTION_GROUP' ? groupTotalPoints : draft.points}
                  onChange={(e) => setDraft((p) => ({ ...p, points: Number(e.target.value) || 1 }))}
                />
              </Field>

              <Field label="Thang đo đánh giá (4 mức độ)">
                <UiSelect
                  className="t-input t-input--sm"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
                >
                  {DIFFICULTY_CHOICES.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </UiSelect>
              </Field>
            </div>

            {draft.question_type === 'SHORT_ANSWER' && (
              <p className="qd-helper-text qd-helper-text--brand">
                Câu hỏi Tự luận sẽ giữ cố định (fix cứng) mức điểm này khi đưa vào Ma trận và Đề thi.
              </p>
            )}

            <div className="t-form-grid" style={{ marginTop: 8 }}>
              <div className="qd-field-block" style={{ gridColumn: '1 / -1' }}>
                <label className="t-field__label">Lời giải / Giải thích chi tiết (sau khi làm bài)</label>
                <LatexInputControl
                  as="textarea"
                  rows={2}
                  value={draft.explanation}
                  onChange={(val) => setDraft((p) => ({ ...p, explanation: val }))}
                  placeholder="Giải thích vì sao đáp án này đúng hoặc tóm tắt các bước giải…"
                />
              </div>
              <Field label="Thẻ phân loại (Tags, cách nhau dấu phẩy)" wide>
                <input
                  type="text"
                  className="t-input t-input--sm"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="VD: giữa kỳ, đọc hiểu, nâng cao"
                />
              </Field>
              <div style={{ gridColumn: '1 / -1' }}>
                <OutcomeMultiSelectField
                  courseId={courseId}
                  selectedIds={outcomeIds}
                  onChange={setOutcomeIds}
                />
              </div>
              {liEffectiveConfig?.enabled && draft.question_type !== 'QUESTION_GROUP' && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <KnowledgeMappingFields
                    courseId={courseId}
                    lessonId={lessonId}
                    effectiveConfig={liEffectiveConfig}
                    value={parentLiMap}
                    onChange={setParentLiMap}
                  />
                </div>
              )}
            </div>
          </div>

          {err && (
            <p className="t-field__error" role="alert">
              {err}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
};
