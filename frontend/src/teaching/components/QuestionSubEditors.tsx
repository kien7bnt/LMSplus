/**
 * LMSPLUS — Các khối soạn thảo & xem trước chi tiết cho từng dạng câu hỏi (tham khảo EDUcoremate).
 * Tái sử dụng chung cho cả:
 *  - Bộ tạo / chỉnh sửa từng dạng câu hỏi (7 dạng đơn lẻ)
 *  - Từng câu hỏi con bên trong Câu hỏi chùm (QUESTION_GROUP)
 *  - Bước Xem trước giao diện học viên
 */
import React, { useMemo, useRef, useState } from 'react';
import type {
  FillBlankItemSpec,
  MatchingItemSpec,
  MatchingPairSpec,
  QuestionMediaItem,
  QuestionMediaType,
  QuestionOptionSpec,
  QuestionSpec,
  QuestionType,
} from '../apiTypes';
import { BlankAnswerInput } from './BlankAnswerInput';
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconGripVertical,
  IconPlus,
  IconRotateCcw,
  IconShuffle,
  IconTextCursor,
  IconTrash,
} from './Icons';
import {
  LatexInputControl,
  LatexOptionTarget,
  LatexOptionsAssistant,
  MathText,
} from './LatexSupport';
import { MatchingConnectBoard } from './MatchingConnectBoard';
import {
  QuestionMediaControl,
  QuestionMediaGallery,
  QuestionMediaPreview,
  normalizeEditorMediaItems,
} from './QuestionMediaControl';
import { Tone } from '../ui';

export interface QuestionDraft {
  id: string;
  question_type: QuestionType;
  prompt: string;
  media_url: string | null;
  media_type: QuestionMediaType;
  media_items?: QuestionMediaItem[];
  options: QuestionOptionSpec[];
  blanks: FillBlankItemSpec[];
  case_sensitive: boolean;
  ordering_answer: string;
  matching_left: MatchingItemSpec[];
  matching_right: MatchingItemSpec[];
  matching_pairs: MatchingPairSpec[];
  sample_answer: string;
  keywords_text: string;
  manual_review: boolean;
  points: number;
  explanation: string;
  group_title: string;
  child_questions: QuestionDraft[];
}

export function uidShort(prefix = 'q'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function extractFillBlankMarkers(
  rawText: string,
  prevBlanks: FillBlankItemSpec[] = []
): FillBlankItemSpec[] {
  const matches = String(rawText || '').match(/\[([^\]]+)\]/g) || [];
  return matches.map((m, idx) => {
    const clean = m.replace(/^\[|\]$/g, '').trim();
    const prev = prevBlanks[idx];
    const hasPrev = Boolean(prev?.acceptable_answers && prev.acceptable_answers.length > 0);
    return {
      index: idx + 1,
      acceptable_answers: hasPrev ? prev.acceptable_answers : clean ? [clean] : [],
    };
  });
}

export function parseOrderingRawText(
  rawText: string,
  prevAnswer = ''
): { items: string[]; cleanPrompt: string; answer: string } {
  let text = String(rawText || '').trim();
  let extracted = prevAnswer;
  const braceMatch = text.match(/\{([^{}\r\n]+)\}/);
  if (braceMatch && braceMatch[1]?.trim()) {
    extracted = braceMatch[1].trim();
    text = text.replace(/\{[^{}\r\n]+\}/g, '').trim();
  }
  const normalizedLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^[._…/\-\s]+$/.test(l))
    .map((l) => l.replace(/^\s*#\s*/, '').replace(/^\s*\/+\s*|\s*\/+\s*$/g, '').trim())
    .filter(Boolean)
    .join(' / ');
  const items = normalizedLines
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    items,
    cleanPrompt: items.length >= 2 ? items.join(' / ') : text,
    answer: extracted,
  };
}

export function createEmptyQuestionDraft(type: QuestionType = 'SINGLE_CHOICE', index = 1): QuestionDraft {
  const id = uidShort('qd');
  const defaultScore = type === 'SHORT_ANSWER' ? 2 : 1;
  const options: QuestionOptionSpec[] =
    type === 'TRUE_FALSE'
      ? [
          { id: 'true', text: 'Đúng', is_correct: true, feedback: '' },
          { id: 'false', text: 'Sai', is_correct: false, feedback: '' },
        ]
      : [
          { id: 'opt_a', text: '', is_correct: true, feedback: '' },
          { id: 'opt_b', text: '', is_correct: type === 'MULTIPLE_CHOICE', feedback: '' },
          { id: 'opt_c', text: '', is_correct: false, feedback: '' },
          { id: 'opt_d', text: '', is_correct: false, feedback: '' },
        ];
  const mL1 = `${id}_L1`;
  const mL2 = `${id}_L2`;
  const mL3 = `${id}_L3`;
  const mR1 = `${id}_R1`;
  const mR2 = `${id}_R2`;
  const mR3 = `${id}_R3`;

  return {
    id,
    question_type: type,
    prompt: '',
    media_url: null,
    media_type: 'text',
    media_items: [],
    options,
    blanks: [],
    case_sensitive: false,
    ordering_answer: '',
    matching_left: [
      { id: mL1, text: '' },
      { id: mL2, text: '' },
      { id: mL3, text: '' },
    ],
    matching_right: [
      { id: mR1, text: '' },
      { id: mR2, text: '' },
      { id: mR3, text: '' },
    ],
    matching_pairs: [
      { left_id: mL1, right_id: mR1 },
      { left_id: mL2, right_id: mR2 },
      { left_id: mL3, right_id: mR3 },
    ],
    sample_answer: '',
    keywords_text: '',
    manual_review: true,
    points: defaultScore,
    explanation: '',
    group_title: '',
    child_questions:
      type === 'QUESTION_GROUP' ? [createEmptyQuestionDraft('SINGLE_CHOICE', index)] : [],
  };
}

export function draftFromQuestionSpec(spec: Partial<QuestionSpec>): QuestionDraft {
  const qType: QuestionType = (spec.question_type as QuestionType) || 'SINGLE_CHOICE';
  const base = createEmptyQuestionDraft(qType);
  const ak = spec.answer_key || {};
  const correctIds = new Set(ak.correct_option_ids || []);

  let options = base.options;
  if (qType === 'TRUE_FALSE') {
    const boolAns =
      typeof ak.boolean_answer === 'boolean'
        ? ak.boolean_answer
        : Array.isArray(spec.options)
          ? !spec.options.find((o) => o.id === 'false')?.is_correct
          : true;
    const tText = spec.options?.[0]?.text || 'Đúng';
    const fText = spec.options?.[1]?.text || 'Sai';
    options = [
      { id: 'true', text: tText, is_correct: boolAns, feedback: '' },
      { id: 'false', text: fText, is_correct: !boolAns, feedback: '' },
    ];
  } else if (Array.isArray(spec.options) && spec.options.length > 0) {
    options = spec.options.map((o, idx) => ({
      id: o.id || `opt_${idx + 1}`,
      text: o.text || '',
      is_correct: Boolean(o.is_correct) || (o.id ? correctIds.has(o.id) : false),
      feedback: o.feedback || '',
      media_url: o.media_url || null,
      media_type: o.media_type || (o.media_url ? 'image' : 'text'),
    }));
  }

  let blanks: FillBlankItemSpec[] = [];
  if (qType === 'FILL_BLANK') {
    if (Array.isArray(ak.blanks) && ak.blanks.length > 0) {
      blanks = ak.blanks.map((b, idx) => ({
        index: b.index || idx + 1,
        acceptable_answers: Array.isArray(b.acceptable_answers) ? b.acceptable_answers : [],
      }));
    } else if (Array.isArray(ak.accepted_texts) && ak.accepted_texts.length > 0) {
      const fromPrompt = extractFillBlankMarkers(spec.prompt || '');
      blanks =
        fromPrompt.length > 1
          ? fromPrompt.map((b, i) => ({
              index: i + 1,
              acceptable_answers: b.acceptable_answers.length ? b.acceptable_answers : ak.accepted_texts || [],
            }))
          : [{ index: 1, acceptable_answers: ak.accepted_texts }];
    } else {
      blanks = extractFillBlankMarkers(spec.prompt || '');
    }
  }

  const md = spec.matching_data || ak;
  const matchingLeft =
    Array.isArray(md?.left_items) && md.left_items.length >= 2 ? md.left_items : base.matching_left;
  const matchingRight =
    Array.isArray(md?.right_items) && md.right_items.length >= 2 ? md.right_items : base.matching_right;
  const matchingPairs =
    Array.isArray(md?.correct_pairs) && md.correct_pairs.length > 0 ? md.correct_pairs : base.matching_pairs;

  const orderingItems = Array.isArray(ak.ordering_items) ? ak.ordering_items : spec.ordering_items || [];
  const promptText =
    spec.prompt || (orderingItems.length >= 2 ? orderingItems.join(' / ') : '');

  const childQs =
    qType === 'QUESTION_GROUP' && Array.isArray(spec.child_questions) && spec.child_questions.length > 0
      ? spec.child_questions.map((cq) => draftFromQuestionSpec(cq))
      : base.child_questions;

  return {
    ...base,
    id: spec.id || base.id,
    question_type: qType,
    prompt: promptText,
    media_url: spec.media_url || null,
    media_type: spec.media_type || (spec.media_url ? 'image' : 'text'),
    media_items: normalizeEditorMediaItems(
      spec.media_items,
      spec.media_url || null,
      spec.media_type || (spec.media_url ? 'image' : 'text')
    ),
    options,
    blanks,
    case_sensitive: Boolean(ak.case_sensitive),
    ordering_answer: ak.correct_sentence || '',
    matching_left: matchingLeft,
    matching_right: matchingRight,
    matching_pairs: matchingPairs,
    sample_answer: ak.sample_answer || (Array.isArray(ak.accepted_texts) ? ak.accepted_texts[0] || '' : ''),
    keywords_text: Array.isArray(ak.keywords) ? ak.keywords.join(', ') : '',
    manual_review: ak.manual_review !== undefined ? Boolean(ak.manual_review) : true,
    points: Number(spec.points ?? base.points) || base.points,
    explanation: spec.explanation || '',
    group_title: spec.group_title || ak.group_title || '',
    child_questions: childQs,
  };
}

export function validateQuestionDraft(draft: QuestionDraft, prefix = ''): string | null {
  const tag = prefix ? `${prefix}: ` : '';
  const type = draft.question_type;

  if (type === 'QUESTION_GROUP') {
    if (!draft.prompt.trim()) return `${tag}Vui lòng nhập nội dung đoạn văn / ngữ cảnh dùng chung.`;
    if (draft.child_questions.length === 0) return `${tag}Cần ít nhất 1 câu hỏi con trong chùm câu hỏi.`;
    for (let i = 0; i < draft.child_questions.length; i += 1) {
      const childErr = validateQuestionDraft(draft.child_questions[i], `Câu con #${i + 1}`);
      if (childErr) return childErr;
    }
    return null;
  }

  if (!draft.prompt.trim()) {
    return `${tag}Vui lòng nhập nội dung câu hỏi.`;
  }

  if (type === 'FILL_BLANK') {
    if (draft.blanks.length === 0 || draft.blanks.some((b) => b.acceptable_answers.length === 0)) {
      return `${tag}Cần ít nhất 1 ô trống [đáp_án] và đáp án chấp nhận.`;
    }
  }

  if (type === 'SINGLE_CHOICE' || type === 'MULTIPLE_CHOICE') {
    const validOpts = draft.options.filter((o) => o.text.trim() || o.media_url);
    if (validOpts.length < 2) return `${tag}Cần ít nhất 2 phương án trả lời hợp lệ.`;
    const correctCount = validOpts.filter((o) => o.is_correct).length;
    if (type === 'SINGLE_CHOICE' && correctCount !== 1) {
      return `${tag}Trắc nghiệm đơn yêu cầu chọn đúng 1 đáp án đúng.`;
    }
    if (type === 'MULTIPLE_CHOICE' && correctCount < 1) {
      return `${tag}Câu hỏi nhiều lựa chọn cần chọn ít nhất 1 đáp án đúng.`;
    }
  }

  if (type === 'ORDERING') {
    const parsed = parseOrderingRawText(draft.prompt, draft.ordering_answer);
    if (!parsed.answer.trim()) {
      return `${tag}Vui lòng nhập Câu hoàn chỉnh đúng cho dạng Sắp xếp từ / câu.`;
    }
    if (parsed.items.length < 2 && parsed.answer.trim().split(/\s+/).filter(Boolean).length < 2) {
      return `${tag}Cần ít nhất 2 từ hoặc cụm từ cách nhau bởi dấu "/" để học sinh sắp xếp.`;
    }
  }

  if (type === 'MATCHING') {
    const validL = draft.matching_left.filter((i) => i.text.trim() || i.media_url);
    const validR = draft.matching_right.filter((i) => i.text.trim() || i.media_url);
    if (validL.length < 2 || validR.length < 2) {
      return `${tag}Câu hỏi ghép đôi cần tối thiểu 2 mục ở Cột A và 2 mục ở Cột B.`;
    }
    const validLIds = new Set(validL.map((i) => i.id));
    const validRIds = new Set(validR.map((i) => i.id));
    const validPairs = draft.matching_pairs.filter((p) => validLIds.has(p.left_id) && validRIds.has(p.right_id));
    if (validPairs.length === 0) {
      return `${tag}Vui lòng nối ít nhất 1 cặp ghép đúng trên bảng ghép đôi.`;
    }
  }

  if (type === 'SHORT_ANSWER' && !(Number(draft.points) > 0)) {
    return `${tag}Câu hỏi tự luận bắt buộc phải nhập điểm câu hỏi (> 0).`;
  }

  return null;
}

export function serializeQuestionDraft(draft: QuestionDraft): Record<string, unknown> {
  const type = draft.question_type;
  const normalizedMedia = normalizeEditorMediaItems(draft.media_items, draft.media_url, draft.media_type);
  const primaryMedia = normalizedMedia[0] || null;
  const base: Record<string, unknown> = {
    id: draft.id,
    question_type: type,
    prompt: draft.prompt.trim(),
    points: Number(draft.points) > 0 ? Number(draft.points) : 1,
    explanation: draft.explanation.trim(),
    media_url: primaryMedia ? primaryMedia.url : null,
    media_type: primaryMedia ? primaryMedia.media_type : null,
    media_items: normalizedMedia,
  };

  if (type === 'QUESTION_GROUP') {
    const children = draft.child_questions.map((cq) => serializeQuestionDraft(cq));
    const totalPts = Math.round(
      children.reduce((sum, c) => sum + (Number(c.points) || 1), 0) * 100
    ) / 100;
    return {
      ...base,
      group_title: draft.group_title.trim(),
      points: totalPts > 0 ? totalPts : base.points,
      options: [],
      child_questions: children,
      answer_key: {
        group_title: draft.group_title.trim(),
        child_count: children.length,
      },
    };
  }

  if (type === 'SINGLE_CHOICE' || type === 'MULTIPLE_CHOICE') {
    const cleanOpts = draft.options
      .filter((o) => o.text.trim() || o.media_url)
      .map((o, idx) => ({
        id: o.id || `opt_${idx + 1}`,
        text: o.text.trim(),
        is_correct: Boolean(o.is_correct),
        feedback: (o.feedback || '').trim(),
        ...(o.media_url ? { media_url: o.media_url, media_type: o.media_type || 'image' } : {}),
      }));
    const correctIds = cleanOpts.filter((o) => o.is_correct).map((o) => o.id);
    return {
      ...base,
      options: cleanOpts,
      answer_key: { correct_option_ids: correctIds },
    };
  }

  if (type === 'TRUE_FALSE') {
    const trueOpt = draft.options[0] || { id: 'true', text: 'Đúng', is_correct: true };
    const falseOpt = draft.options[1] || { id: 'false', text: 'Sai', is_correct: false };
    const boolAns = Boolean(trueOpt.is_correct) && !falseOpt.is_correct;
    return {
      ...base,
      options: [
        { id: 'true', text: trueOpt.text.trim() || 'Đúng', is_correct: boolAns, feedback: '' },
        { id: 'false', text: falseOpt.text.trim() || 'Sai', is_correct: !boolAns, feedback: '' },
      ],
      answer_key: {
        correct_option_ids: [boolAns ? 'true' : 'false'],
        boolean_answer: boolAns,
      },
    };
  }

  if (type === 'FILL_BLANK') {
    const cleanBlanks = draft.blanks
      .map((b, idx) => ({
        index: idx + 1,
        acceptable_answers: b.acceptable_answers.map((s) => s.trim()).filter(Boolean),
      }))
      .filter((b) => b.acceptable_answers.length > 0);
    const acceptedTexts =
      cleanBlanks.length === 1
        ? cleanBlanks[0].acceptable_answers
        : cleanBlanks.map((b) => b.acceptable_answers[0]).filter(Boolean);
    return {
      ...base,
      options: [],
      answer_key: {
        accepted_texts: acceptedTexts,
        blanks: cleanBlanks,
        case_sensitive: Boolean(draft.case_sensitive),
      },
    };
  }

  if (type === 'ORDERING') {
    const parsed = parseOrderingRawText(draft.prompt, draft.ordering_answer);
    const items =
      parsed.items.length >= 2
        ? parsed.items
        : parsed.answer.trim().split(/\s+/).filter(Boolean);
    return {
      ...base,
      prompt: parsed.cleanPrompt || draft.prompt.trim(),
      options: [],
      answer_key: {
        ordering_items: items,
        correct_sentence: parsed.answer.trim(),
        case_sensitive: Boolean(draft.case_sensitive),
      },
    };
  }

  if (type === 'MATCHING') {
    const cleanL = draft.matching_left
      .filter((i) => i.text.trim() || i.media_url)
      .map((i) => ({
        id: i.id,
        text: i.text.trim(),
        ...(i.media_url ? { media_url: i.media_url, media_type: i.media_type || 'image' } : {}),
      }));
    const cleanR = draft.matching_right
      .filter((i) => i.text.trim() || i.media_url)
      .map((i) => ({
        id: i.id,
        text: i.text.trim(),
        ...(i.media_url ? { media_url: i.media_url, media_type: i.media_type || 'image' } : {}),
      }));
    const lSet = new Set(cleanL.map((i) => i.id));
    const rSet = new Set(cleanR.map((i) => i.id));
    const cleanPairs = draft.matching_pairs.filter((p) => lSet.has(p.left_id) && rSet.has(p.right_id));
    return {
      ...base,
      options: [],
      answer_key: {
        left_items: cleanL,
        right_items: cleanR,
        correct_pairs: cleanPairs,
      },
    };
  }

  // SHORT_ANSWER (Tự luận)
  const kws = draft.keywords_text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    ...base,
    options: [],
    answer_key: {
      sample_answer: draft.sample_answer.trim(),
      keywords: kws,
      manual_review: draft.manual_review,
    },
  };
}

export const SingleQuestionEditorBody: React.FC<{
  draft: QuestionDraft;
  onChange: (next: QuestionDraft) => void;
  courseId?: string | null;
  hideMediaControl?: boolean;
  onToast?: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}> = ({ draft, onChange, courseId, hideMediaControl = false, onToast }) => {
  const qType = draft.question_type;
  const [activeOptionTarget, setActiveOptionTarget] = useState<LatexOptionTarget | null>(null);
  const optionInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const matchLeftRefs = useRef<Array<HTMLInputElement | null>>([]);
  const matchRightRefs = useRef<Array<HTMLInputElement | null>>([]);
  const blankTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [dragLeftIdx, setDragLeftIdx] = useState<number | null>(null);
  const [dragRightIdx, setDragRightIdx] = useState<number | null>(null);

  const setPatch = (patch: Partial<QuestionDraft>) => onChange({ ...draft, ...patch });

  // ----- Fill Blank Prompt & Marker Synchronization -----
  const handleFillBlankPromptChange = (nextPrompt: string) => {
    const nextBlanks = extractFillBlankMarkers(nextPrompt, draft.blanks);
    setPatch({ prompt: nextPrompt, blanks: nextBlanks });
  };

  const handleCreateBlankMarker = () => {
    const el = blankTextareaRef.current;
    const text = draft.prompt || '';
    if (el) {
      const start = el.selectionStart ?? text.length;
      const end = el.selectionEnd ?? text.length;
      if (start !== end) {
        const selected = text.slice(start, end).trim();
        if (selected && !selected.startsWith('[')) {
          const updated = `${text.slice(0, start)}[${selected}]${text.slice(end)}`;
          handleFillBlankPromptChange(updated);
          onToast?.(`Đã tạo ô trống [${selected}]`, 'success');
          return;
        }
      }
      const nextNum = draft.blanks.length + 1;
      const snippet = `[đáp_án_${nextNum}]`;
      const updated = `${text.slice(0, start)}${snippet}${text.slice(end)}`;
      handleFillBlankPromptChange(updated);
      window.setTimeout(() => {
        el.focus();
        el.setSelectionRange(start + 1, start + snippet.length - 1);
      }, 20);
      return;
    }
    const nextNum = draft.blanks.length + 1;
    handleFillBlankPromptChange(`${text}${text && !text.endsWith(' ') ? ' ' : ''}[đáp_án_${nextNum}]`);
  };

  // ----- Choice Options Helpers -----
  const toggleCorrectOption = (idx: number) => {
    const nextOpts =
      qType === 'SINGLE_CHOICE' || qType === 'TRUE_FALSE'
        ? draft.options.map((o, i) => ({ ...o, is_correct: i === idx }))
        : draft.options.map((o, i) => (i === idx ? { ...o, is_correct: !o.is_correct } : o));
    setPatch({ options: nextOpts });
  };

  const updateOptionAt = (idx: number, patch: Partial<QuestionOptionSpec>) => {
    setPatch({
      options: draft.options.map((o, i) => (i === idx ? { ...o, ...patch } : o)),
    });
  };

  // ----- Ordering Helpers -----
  const parsedOrdering = useMemo(
    () => parseOrderingRawText(draft.prompt, draft.ordering_answer),
    [draft.prompt, draft.ordering_answer]
  );

  const shuffleFromCorrectSentence = () => {
    const words = draft.ordering_answer.trim().split(/\s+/).filter(Boolean);
    if (words.length < 2) {
      onToast?.('Câu hoàn chỉnh đúng cần ít nhất 2 từ để tách & xáo trộn.', 'error');
      return;
    }
    const arr = [...words];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    setPatch({ prompt: arr.join(' / ') });
    onToast?.('Đã tách từ và xáo trộn vào đề bài.', 'success');
  };

  // ----- Matching Helpers -----
  const addMatchingPair = () => {
    const n = Math.max(draft.matching_left.length, draft.matching_right.length) + 1;
    const newLId = uidShort(`L${n}`);
    const newRId = uidShort(`R${n}`);
    setPatch({
      matching_left: [...draft.matching_left, { id: newLId, text: '' }],
      matching_right: [...draft.matching_right, { id: newRId, text: '' }],
      matching_pairs: [...draft.matching_pairs, { left_id: newLId, right_id: newRId }],
    });
  };

  const shuffleMatchingRight = () => {
    if (draft.matching_right.length < 2) return;
    const arr = [...draft.matching_right];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    setPatch({ matching_right: arr });
  };

  const moveMatchingColItem = (side: 'left' | 'right', idx: number, dir: -1 | 1) => {
    const list = side === 'left' ? [...draft.matching_left] : [...draft.matching_right];
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    [list[idx], list[target]] = [list[target], list[idx]];
    setPatch(side === 'left' ? { matching_left: list } : { matching_right: list });
  };

  const removeMatchingColItem = (side: 'left' | 'right', idx: number) => {
    const list = side === 'left' ? draft.matching_left : draft.matching_right;
    if (list.length <= 2) return;
    const removed = list[idx];
    const nextList = list.filter((_, i) => i !== idx);
    const nextPairs = draft.matching_pairs.filter((p) =>
      side === 'left' ? p.left_id !== removed.id : p.right_id !== removed.id
    );
    setPatch(
      side === 'left'
        ? { matching_left: nextList, matching_pairs: nextPairs }
        : { matching_right: nextList, matching_pairs: nextPairs }
    );
  };

  const autoPairByRow = () => {
    const count = Math.min(draft.matching_left.length, draft.matching_right.length);
    const nextPairs: MatchingPairSpec[] = [];
    for (let i = 0; i < count; i += 1) {
      nextPairs.push({ left_id: draft.matching_left[i].id, right_id: draft.matching_right[i].id });
    }
    setPatch({ matching_pairs: nextPairs });
  };

  return (
    <div className="qd-editor-stack">
      {/* 1. Nội dung câu hỏi (tách riêng Fill Blank với nút tạo [ô_trống]) */}
      {qType === 'FILL_BLANK' ? (
        <div className="qd-fillblank-box">
          <div className="qd-section-head">
            <span className="t-field__label">
              Nội dung câu hỏi Điền khuyết <span aria-hidden="true">*</span>
            </span>
            <button
              type="button"
              className="em-qact-btn em-qact-btn--active"
              onClick={handleCreateBlankMarker}
            >
              <IconTextCursor size={13} />
              <span>Tạo ô trống [ ... ]</span>
            </button>
          </div>
          <p className="qd-helper-text">
            Bôi đen từ khóa rồi nhấn <strong>Tạo ô trống [ ... ]</strong> hoặc tự gõ <code>[đáp_án]</code> trực tiếp trong đoạn văn.
          </p>
          <textarea
            ref={blankTextareaRef}
            className="t-input"
            rows={3}
            value={draft.prompt}
            onChange={(e) => handleFillBlankPromptChange(e.target.value)}
            placeholder="Ví dụ: Thủ đô của Việt Nam là [Hà Nội] và thành phố lớn nhất là [Hồ Chí Minh]."
          />
          {draft.prompt && (
            <div className="qd-preview-line">
              <span className="t-small t-muted">Hiển thị (ẩn đáp án cho học viên): </span>
              <MathText text={draft.prompt.replace(/\[([^\]]+)\]/g, ' [ ___ ] ')} />
            </div>
          )}

          {draft.blanks.length > 0 && (
            <div className="qd-blanks-list">
              <div className="qd-section-head">
                <strong className="t-small">Đáp án các ô trống đã phát hiện ({draft.blanks.length}):</strong>
                <label className="qd-inline-check">
                  <input
                    type="checkbox"
                    checked={draft.case_sensitive}
                    onChange={(e) => setPatch({ case_sensitive: e.target.checked })}
                  />
                  <span>Phân biệt chữ HOA/thường</span>
                </label>
              </div>
              {draft.blanks.map((b, idx) => (
                <div key={b.index} className="qd-blank-item">
                  <span className="qd-blank-badge tabular-nums">Ô #{b.index}</span>
                  <BlankAnswerInput
                    answers={b.acceptable_answers}
                    onChange={(nextAns) => {
                      const nextBlanks = draft.blanks.map((item, i) =>
                        i === idx ? { ...item, acceptable_answers: nextAns } : item
                      );
                      setPatch({ blanks: nextBlanks });
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="qd-field-block">
          <label className="t-field__label">
            Nội dung câu hỏi {qType === 'ORDERING' ? '(các cụm từ cách nhau bởi "/")' : ''}{' '}
            <span aria-hidden="true">*</span>
          </label>
          <LatexInputControl
            as="textarea"
            rows={qType === 'ORDERING' ? 2 : 3}
            value={draft.prompt}
            onChange={(next) => {
              if (qType === 'ORDERING') {
                const parsed = parseOrderingRawText(next, draft.ordering_answer);
                setPatch({
                  prompt: next,
                  ordering_answer: parsed.answer || draft.ordering_answer,
                });
              } else {
                setPatch({ prompt: next });
              }
            }}
            placeholder={
              qType === 'ORDERING'
                ? 'Ví dụ: missed / the / because / date / got / I / wrong. (hoặc nhập câu đúng bên dưới rồi bấm Tách & Xáo trộn)'
                : 'Nhập nội dung câu hỏi (hỗ trợ công thức LaTeX $...$)…'
            }
          />
        </div>
      )}

      {!hideMediaControl && (
        <QuestionMediaControl
          courseId={courseId}
          url={draft.media_url}
          mediaType={draft.media_type}
          items={draft.media_items}
          multiple
          onChange={(url, mediaType) => setPatch({ media_url: url, media_type: mediaType })}
          onItemsChange={(mediaItems) =>
            setPatch({
              media_items: mediaItems,
              media_url: mediaItems[0]?.url || null,
              media_type: mediaItems[0]?.media_type || 'text',
            })
          }
        />
      )}

      {/* 2. Single Choice / Multiple Choice */}
      {(qType === 'SINGLE_CHOICE' || qType === 'MULTIPLE_CHOICE') && (
        <div className="qd-options-section">
          <div className="qd-section-head">
            <span className="t-field__label">
              Lựa chọn đáp án{' '}
              <span className="t-muted" style={{ fontWeight: 400 }}>
                {qType === 'SINGLE_CHOICE' ? '(Chỉ chọn 1 đáp án đúng)' : '(Có thể chọn nhiều đáp án đúng)'}
              </span>
            </span>
            {draft.options.length < 8 && (
              <button
                type="button"
                className="em-qact-btn"
                onClick={() =>
                  setPatch({
                    options: [
                      ...draft.options,
                      { id: uidShort('opt'), text: '', is_correct: false, feedback: '' },
                    ],
                  })
                }
              >
                <IconPlus size={12} /> Thêm phương án
              </button>
            )}
          </div>

          <LatexOptionsAssistant
            activeTarget={activeOptionTarget}
            previewItems={draft.options.map((o, idx) => ({
              label: `Phương án ${String.fromCharCode(65 + idx)}`,
              value: o.text || '',
            }))}
          />

          <div className="qd-options-list">
            {draft.options.map((opt, idx) => {
              const letter = String.fromCharCode(65 + idx);
              return (
                <div key={opt.id || idx} className={`qd-option-row ${opt.is_correct ? 'is-correct' : ''}`}>
                  <button
                    type="button"
                    onClick={() => toggleCorrectOption(idx)}
                    aria-pressed={Boolean(opt.is_correct)}
                    title={opt.is_correct ? 'Đáp án đúng' : 'Đánh dấu là đáp án đúng'}
                    className={`qd-opt-check ${qType === 'MULTIPLE_CHOICE' ? 'is-square' : 'is-circle'} ${opt.is_correct ? 'is-checked' : ''}`}
                  >
                    {opt.is_correct ? <IconCheck size={14} /> : letter}
                  </button>
                  <input
                    ref={(el) => {
                      optionInputRefs.current[idx] = el;
                    }}
                    type="text"
                    className="t-input t-input--sm qd-opt-input"
                    value={opt.text}
                    placeholder={`Đáp án ${letter}…`}
                    onFocus={() =>
                      setActiveOptionTarget({
                        label: `Phương án ${letter}`,
                        value: opt.text || '',
                        inputEl: optionInputRefs.current[idx] || null,
                        onChange: (nextVal) => updateOptionAt(idx, { text: nextVal }),
                      })
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      updateOptionAt(idx, { text: val });
                      setActiveOptionTarget({
                        label: `Phương án ${letter}`,
                        value: val,
                        inputEl: optionInputRefs.current[idx] || null,
                        onChange: (nextVal) => updateOptionAt(idx, { text: nextVal }),
                      });
                    }}
                  />
                  <QuestionMediaControl
                    compact
                    courseId={courseId}
                    allowedTypes={['image']}
                    url={opt.media_url}
                    mediaType={opt.media_type}
                    onChange={(url, mType) => updateOptionAt(idx, { media_url: url, media_type: mType })}
                  />
                  {draft.options.length > 2 && (
                    <button
                      type="button"
                      className="em-qact-icon em-qact-icon--danger"
                      title="Xóa phương án"
                      aria-label={`Xóa phương án ${letter}`}
                      onClick={() => {
                        const filtered = draft.options.filter((_, i) => i !== idx);
                        if (qType === 'SINGLE_CHOICE' && !filtered.some((o) => o.is_correct) && filtered[0]) {
                          filtered[0] = { ...filtered[0], is_correct: true };
                        }
                        setPatch({ options: filtered });
                      }}
                    >
                      <IconTrash size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. True / False */}
      {qType === 'TRUE_FALSE' && (
        <div className="qd-tf-box">
          <div className="qd-section-head">
            <span className="t-field__label">Đáp án Đúng / Sai (True / False)</span>
            <span className="t-small t-muted">Chọn 1 mệnh đề đúng</span>
          </div>
          <div className="qd-tf-grid">
            {draft.options.slice(0, 2).map((opt, idx) => (
              <div
                key={opt.id || idx}
                role="button"
                tabIndex={0}
                onClick={() => toggleCorrectOption(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleCorrectOption(idx);
                  }
                }}
                className={`qd-tf-card ${opt.is_correct ? 'is-correct' : ''}`}
              >
                <span className={`qd-opt-check is-circle ${opt.is_correct ? 'is-checked' : ''}`}>
                  {opt.is_correct ? <IconCheck size={14} /> : idx === 0 ? 'Đ' : 'S'}
                </span>
                <input
                  type="text"
                  className="qd-tf-card__input"
                  value={opt.text}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => updateOptionAt(idx, { text: e.target.value })}
                  placeholder={idx === 0 ? 'Đúng' : 'Sai'}
                />
                {opt.is_correct && <Tone tone="success">Đáp án đúng</Tone>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Ordering */}
      {qType === 'ORDERING' && (
        <div className="qd-ordering-box">
          <div className="qd-section-head">
            <div>
              <span className="t-field__label">Cấu hình Sắp xếp từ / câu</span>
              <p className="qd-helper-text">
                Nhập câu hoàn chỉnh bên dưới rồi bấm <strong>Tách &amp; Xáo trộn từ câu đúng</strong>, hoặc gõ từng cụm cách nhau dấu <code>/</code> ở nội dung câu hỏi.
              </p>
            </div>
            {draft.ordering_answer.trim() && (
              <button
                type="button"
                className="em-qact-btn em-qact-btn--active"
                onClick={shuffleFromCorrectSentence}
              >
                <IconShuffle size={13} />
                <span>Tách &amp; Xáo trộn từ câu đúng</span>
              </button>
            )}
          </div>

          {parsedOrdering.items.length >= 2 && (
            <div className="qd-ordering-chips-preview">
              <span className="t-small t-muted">
                Các thẻ từ hiển thị cho học viên ({parsedOrdering.items.length} cụm):
              </span>
              <div className="qd-chip-row">
                {parsedOrdering.items.map((tok, idx) => (
                  <span key={`${tok}-${idx}`} className="qd-order-chip">
                    {tok}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="qd-field-block">
            <label className="t-field__label">
              Câu hoàn chỉnh đúng (Đáp án chuẩn) <span aria-hidden="true">*</span>
            </label>
            <input
              type="text"
              className="t-input t-input--sm"
              value={draft.ordering_answer}
              onChange={(e) => setPatch({ ordering_answer: e.target.value })}
              placeholder="Ví dụ: I missed the party because I got the date wrong."
            />
          </div>
        </div>
      )}

      {/* 5. Matching */}
      {qType === 'MATCHING' && (
        <div className="qd-matching-builder">
          <div className="qd-section-head">
            <div>
              <span className="t-field__label">Cấu hình các cặp Ghép đôi</span>
              <p className="qd-helper-text">
                Kéo thả hoặc dùng nút ↑ / ↓ để sắp xếp từng cột, sau đó nối cặp đúng trên Bảng thiết lập bên dưới.
              </p>
            </div>
            <div className="t-actions">
              <button type="button" className="em-qact-btn" onClick={shuffleMatchingRight}>
                <IconShuffle size={12} />
                <span>Đảo vị trí Cột B</span>
              </button>
              <button type="button" className="em-qact-btn em-qact-btn--active" onClick={addMatchingPair}>
                <IconPlus size={12} />
                <span>Thêm cặp ghép mới</span>
              </button>
            </div>
          </div>

          <LatexOptionsAssistant
            activeTarget={activeOptionTarget}
            previewItems={[
              ...draft.matching_left.map((item, idx) => ({ label: `Ô A${idx + 1}`, value: item.text })),
              ...draft.matching_right.map((item, idx) => ({ label: `Ô B${idx + 1}`, value: item.text })),
            ]}
          />

          <div className="qd-match-cols-grid">
            {/* Cột A */}
            <div className="qd-match-col-card">
              <div className="qd-match-col-card__head">
                <span className="qd-match-col-card__title">
                  <span className="qd-match-badge qd-match-badge--left">A</span>
                  Cột A (Vế trái — {draft.matching_left.length} ô)
                </span>
                <button
                  type="button"
                  className="em-qact-btn"
                  onClick={() =>
                    setPatch({
                      matching_left: [...draft.matching_left, { id: uidShort('L'), text: '' }],
                    })
                  }
                >
                  <IconPlus size={12} /> Thêm ô A
                </button>
              </div>
              <div className="qd-match-col-list">
                {draft.matching_left.map((item, idx) => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => setDragLeftIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragLeftIdx !== null && dragLeftIdx !== idx) {
                        const copy = [...draft.matching_left];
                        const [moved] = copy.splice(dragLeftIdx, 1);
                        copy.splice(idx, 0, moved);
                        setPatch({ matching_left: copy });
                      }
                      setDragLeftIdx(null);
                    }}
                    className={`qd-match-edit-row ${dragLeftIdx === idx ? 'is-dragging' : ''}`}
                  >
                    <span className="qd-drag-grip" title="Kéo để đổi vị trí">
                      <IconGripVertical size={14} />
                    </span>
                    <span className="qd-match-badge qd-match-badge--left tabular-nums">A{idx + 1}</span>
                    <input
                      ref={(el) => {
                        matchLeftRefs.current[idx] = el;
                      }}
                      type="text"
                      className="t-input t-input--sm qd-opt-input"
                      value={item.text}
                      placeholder={`Nội dung ô A${idx + 1}…`}
                      onFocus={() =>
                        setActiveOptionTarget({
                          label: `Cột A · Ô A${idx + 1}`,
                          value: item.text,
                          inputEl: matchLeftRefs.current[idx] || null,
                          onChange: (nextVal) =>
                            setPatch({
                              matching_left: draft.matching_left.map((x, i) =>
                                i === idx ? { ...x, text: nextVal } : x
                              ),
                            }),
                        })
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        setPatch({
                          matching_left: draft.matching_left.map((x, i) =>
                            i === idx ? { ...x, text: val } : x
                          ),
                        });
                      }}
                    />
                    <QuestionMediaControl
                      compact
                      courseId={courseId}
                      allowedTypes={['image']}
                      url={item.media_url}
                      mediaType={item.media_type}
                      onChange={(url, mType) =>
                        setPatch({
                          matching_left: draft.matching_left.map((x, i) =>
                            i === idx ? { ...x, media_url: url, media_type: mType } : x
                          ),
                        })
                      }
                    />
                    <div className="qd-move-col">
                      <button
                        type="button"
                        className="qd-move-btn"
                        disabled={idx === 0}
                        title="Đẩy lên"
                        onClick={() => moveMatchingColItem('left', idx, -1)}
                      >
                        <IconArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        className="qd-move-btn"
                        disabled={idx === draft.matching_left.length - 1}
                        title="Đẩy xuống"
                        onClick={() => moveMatchingColItem('left', idx, 1)}
                      >
                        <IconArrowDown size={11} />
                      </button>
                    </div>
                    {draft.matching_left.length > 2 && (
                      <button
                        type="button"
                        className="em-qact-icon em-qact-icon--danger"
                        title="Xóa ô A"
                        onClick={() => removeMatchingColItem('left', idx)}
                      >
                        <IconTrash size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Cột B */}
            <div className="qd-match-col-card">
              <div className="qd-match-col-card__head">
                <span className="qd-match-col-card__title">
                  <span className="qd-match-badge qd-match-badge--right">B</span>
                  Cột B (Vế phải — {draft.matching_right.length} ô)
                </span>
                <button
                  type="button"
                  className="em-qact-btn"
                  onClick={() =>
                    setPatch({
                      matching_right: [...draft.matching_right, { id: uidShort('R'), text: '' }],
                    })
                  }
                >
                  <IconPlus size={12} /> Thêm ô B
                </button>
              </div>
              <div className="qd-match-col-list">
                {draft.matching_right.map((item, idx) => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => setDragRightIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragRightIdx !== null && dragRightIdx !== idx) {
                        const copy = [...draft.matching_right];
                        const [moved] = copy.splice(dragRightIdx, 1);
                        copy.splice(idx, 0, moved);
                        setPatch({ matching_right: copy });
                      }
                      setDragRightIdx(null);
                    }}
                    className={`qd-match-edit-row ${dragRightIdx === idx ? 'is-dragging' : ''}`}
                  >
                    <span className="qd-drag-grip" title="Kéo để đổi vị trí">
                      <IconGripVertical size={14} />
                    </span>
                    <span className="qd-match-badge qd-match-badge--right tabular-nums">B{idx + 1}</span>
                    <input
                      ref={(el) => {
                        matchRightRefs.current[idx] = el;
                      }}
                      type="text"
                      className="t-input t-input--sm qd-opt-input"
                      value={item.text}
                      placeholder={`Nội dung ô B${idx + 1}…`}
                      onFocus={() =>
                        setActiveOptionTarget({
                          label: `Cột B · Ô B${idx + 1}`,
                          value: item.text,
                          inputEl: matchRightRefs.current[idx] || null,
                          onChange: (nextVal) =>
                            setPatch({
                              matching_right: draft.matching_right.map((x, i) =>
                                i === idx ? { ...x, text: nextVal } : x
                              ),
                            }),
                        })
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        setPatch({
                          matching_right: draft.matching_right.map((x, i) =>
                            i === idx ? { ...x, text: val } : x
                          ),
                        });
                      }}
                    />
                    <QuestionMediaControl
                      compact
                      courseId={courseId}
                      allowedTypes={['image']}
                      url={item.media_url}
                      mediaType={item.media_type}
                      onChange={(url, mType) =>
                        setPatch({
                          matching_right: draft.matching_right.map((x, i) =>
                            i === idx ? { ...x, media_url: url, media_type: mType } : x
                          ),
                        })
                      }
                    />
                    <div className="qd-move-col">
                      <button
                        type="button"
                        className="qd-move-btn"
                        disabled={idx === 0}
                        title="Đẩy lên"
                        onClick={() => moveMatchingColItem('right', idx, -1)}
                      >
                        <IconArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        className="qd-move-btn"
                        disabled={idx === draft.matching_right.length - 1}
                        title="Đẩy xuống"
                        onClick={() => moveMatchingColItem('right', idx, 1)}
                      >
                        <IconArrowDown size={11} />
                      </button>
                    </div>
                    {draft.matching_right.length > 2 && (
                      <button
                        type="button"
                        className="em-qact-icon em-qact-icon--danger"
                        title="Xóa ô B"
                        onClick={() => removeMatchingColItem('right', idx)}
                      >
                        <IconTrash size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Visual Matching Connect Board */}
          <div className="qd-match-board-wrap">
            <div className="qd-section-head">
              <strong className="t-small">Bảng thiết lập đoạn nối Ghép đôi (Đáp án chuẩn)</strong>
              <button type="button" className="em-qact-btn" onClick={autoPairByRow}>
                Ghép 1 - 1 theo thứ tự hàng ngang
              </button>
            </div>
            <MatchingConnectBoard
              leftItems={draft.matching_left}
              rightItems={draft.matching_right}
              pairs={draft.matching_pairs}
              onChange={(pairs) => setPatch({ matching_pairs: pairs })}
              leftTitle="Cột A (Vế trái)"
              rightTitle="Cột B (Vế phải)"
              showSummary
            />
          </div>
        </div>
      )}

      {/* 6. Essay / Short Answer */}
      {qType === 'SHORT_ANSWER' && (
        <div className="qd-essay-box">
          <div className="qd-field-block">
            <label className="t-field__label">Đáp án mẫu / Hướng dẫn chấm chi tiết (Rubric)</label>
            <LatexInputControl
              as="textarea"
              rows={4}
              value={draft.sample_answer}
              onChange={(val) => setPatch({ sample_answer: val })}
              placeholder="Nội dung đáp án mẫu, barem điểm từng ý hoặc hướng dẫn chấm…"
            />
          </div>
          <div className="t-form-grid">
            <div className="qd-field-block">
              <label className="t-field__label">Từ khóa chấm gợi ý (cách nhau dấu phẩy)</label>
              <input
                type="text"
                className="t-input t-input--sm"
                value={draft.keywords_text}
                onChange={(e) => setPatch({ keywords_text: e.target.value })}
                placeholder="VD: quorum, leader election, log replication"
              />
            </div>
            <div className="qd-field-block" style={{ justifyContent: 'flex-end' }}>
              <label className="qd-inline-check">
                <input
                  type="checkbox"
                  checked={draft.manual_review}
                  onChange={(e) => setPatch({ manual_review: e.target.checked })}
                />
                <span>Giảng viên chấm điểm thủ công theo thang điểm</span>
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ==========================================================================
 * Xem trước giao diện Học viên (Interactive Preview cho toàn bộ 8 dạng)
 * ========================================================================== */
export const QuestionStudentPreview: React.FC<{ draft: QuestionDraft }> = ({ draft }) => {
  const [pickedSingle, setPickedSingle] = useState<string>('');
  const [pickedMulti, setPickedMulti] = useState<string[]>([]);
  const [orderedChips, setOrderedChips] = useState<string[]>([]);
  const [previewPairs, setPreviewPairs] = useState<MatchingPairSpec[]>([]);
  const [blankInputs, setBlankInputs] = useState<Record<number, string>>({});
  const [essayInput, setEssayInput] = useState('');

  if (draft.question_type === 'QUESTION_GROUP') {
    const totalPts = draft.child_questions.reduce((s, c) => s + (Number(c.points) || 1), 0);
    return (
      <div className="qd-preview-stack">
        <div className="qd-preview-card qd-preview-card--context">
          <div className="qd-preview-card__meta">
            <Tone tone="warning">Ngữ cảnh dùng chung · Câu hỏi chùm</Tone>
            <span className="t-small t-muted tabular-nums">
              {draft.child_questions.length} câu hỏi con · Tổng {totalPts}đ
            </span>
          </div>
          {draft.group_title && <h4 className="qd-preview-card__title">{draft.group_title}</h4>}
          <div className="m-measure qd-preview-card__stem">
            <MathText text={draft.prompt} />
          </div>
          <QuestionMediaGallery items={draft.media_items} url={draft.media_url} mediaType={draft.media_type} />
        </div>

        <div className="qd-preview-children">
          {draft.child_questions.map((cq, idx) => (
            <div key={cq.id} className="qd-preview-child-box">
              <div className="qd-preview-card__meta">
                <strong>Câu {idx + 1}</strong>
                <span className="t-small t-muted tabular-nums">{cq.points}đ</span>
              </div>
              <QuestionStudentPreview draft={cq} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const parsedOrder = parseOrderingRawText(draft.prompt, draft.ordering_answer);
  const orderingPool =
    parsedOrder.items.length >= 2
      ? parsedOrder.items
      : draft.ordering_answer.trim().split(/\s+/).filter(Boolean);

  return (
    <div className="qd-preview-stack">
      <div className="qd-preview-card">
        <div className="qd-preview-card__meta">
          <Tone tone="info">Xem trước chế độ học viên</Tone>
          <span className="t-small t-muted tabular-nums">Điểm: {draft.points}đ</span>
        </div>

        <div className="m-measure qd-preview-card__stem">
          {draft.question_type === 'FILL_BLANK' ? (
            <MathText text={draft.prompt.replace(/\[([^\]]+)\]/g, ' [ ___ ] ')} />
          ) : draft.question_type === 'ORDERING' ? (
            <span>Sắp xếp các từ / cụm từ dưới đây thành câu hoàn chỉnh:</span>
          ) : (
            <MathText text={draft.prompt} />
          )}
        </div>

        <QuestionMediaGallery items={draft.media_items} url={draft.media_url} mediaType={draft.media_type} />

        {(draft.question_type === 'SINGLE_CHOICE' || draft.question_type === 'TRUE_FALSE') && (
          <div className="qd-preview-opts">
            {draft.options
              .filter((o) => o.text.trim() || o.media_url)
              .map((o, idx) => (
                <button
                  key={o.id || idx}
                  type="button"
                  className={`qd-preview-opt ${pickedSingle === o.id ? 'is-selected' : ''}`}
                  onClick={() => setPickedSingle(o.id)}
                >
                  <span className="qd-opt-check is-circle">
                    {draft.question_type === 'TRUE_FALSE' ? (idx === 0 ? 'Đ' : 'S') : String.fromCharCode(65 + idx)}
                  </span>
                  <div className="qd-preview-opt__content">
                    {o.text && <MathText text={o.text} />}
                    {o.media_url && <QuestionMediaPreview url={o.media_url} mediaType={o.media_type} compact />}
                  </div>
                  {o.is_correct && <Tone tone="success">Đáp án chuẩn</Tone>}
                </button>
              ))}
          </div>
        )}

        {draft.question_type === 'MULTIPLE_CHOICE' && (
          <div className="qd-preview-opts">
            {draft.options
              .filter((o) => o.text.trim() || o.media_url)
              .map((o, idx) => {
                const checked = pickedMulti.includes(o.id);
                return (
                  <button
                    key={o.id || idx}
                    type="button"
                    className={`qd-preview-opt ${checked ? 'is-selected' : ''}`}
                    onClick={() =>
                      setPickedMulti((prev) =>
                        prev.includes(o.id) ? prev.filter((x) => x !== o.id) : [...prev, o.id]
                      )
                    }
                  >
                    <span className={`qd-opt-check is-square ${checked ? 'is-checked' : ''}`}>
                      {checked ? <IconCheck size={13} /> : String.fromCharCode(65 + idx)}
                    </span>
                    <div className="qd-preview-opt__content">
                      {o.text && <MathText text={o.text} />}
                      {o.media_url && <QuestionMediaPreview url={o.media_url} mediaType={o.media_type} compact />}
                    </div>
                    {o.is_correct && <Tone tone="success">Đáp án chuẩn</Tone>}
                  </button>
                );
              })}
          </div>
        )}

        {draft.question_type === 'ORDERING' && (
          <div className="qd-preview-ordering">
            <div className="qd-ordering-answer-zone">
              <div className="qd-section-head">
                <span className="t-small t-muted">Câu trả lời của bạn (nhấp vào thẻ bên dưới để sắp xếp):</span>
                {orderedChips.length > 0 && (
                  <button type="button" className="em-qact-btn" onClick={() => setOrderedChips([])}>
                    <IconRotateCcw size={12} /> Làm lại
                  </button>
                )}
              </div>
              <div className="qd-chip-row">
                {orderedChips.length === 0 ? (
                  <span className="t-small t-muted">Chưa chọn thẻ nào…</span>
                ) : (
                  orderedChips.map((tok, i) => (
                    <button
                      key={`${tok}-${i}`}
                      type="button"
                      className="qd-order-chip is-chosen"
                      onClick={() => setOrderedChips((prev) => prev.filter((_, idx) => idx !== i))}
                    >
                      {tok}
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="qd-chip-row">
              {orderingPool.map((tok, idx) => (
                <button
                  key={`${tok}-${idx}`}
                  type="button"
                  className="qd-order-chip"
                  onClick={() => setOrderedChips((prev) => [...prev, tok])}
                >
                  {tok}
                </button>
              ))}
            </div>
            {draft.ordering_answer && (
              <div className="qd-preview-answer-key">
                <strong>Đáp án chuẩn:</strong> {draft.ordering_answer}
              </div>
            )}
          </div>
        )}

        {draft.question_type === 'MATCHING' && (
          <div className="qd-preview-matching">
            <MatchingConnectBoard
              leftItems={draft.matching_left.filter((i) => i.text.trim() || i.media_url)}
              rightItems={draft.matching_right.filter((i) => i.text.trim() || i.media_url)}
              pairs={previewPairs}
              onChange={setPreviewPairs}
              leftTitle="Cột A"
              rightTitle="Cột B"
              showSummary
            />
          </div>
        )}

        {draft.question_type === 'FILL_BLANK' && (
          <div className="qd-preview-blanks">
            {(draft.blanks.length > 0 ? draft.blanks : [{ index: 1, acceptable_answers: [] }]).map((b) => (
              <div key={b.index} className="qd-preview-blank-row">
                <span className="qd-blank-badge tabular-nums">Ô #{b.index}</span>
                <input
                  type="text"
                  className="t-input t-input--sm"
                  value={blankInputs[b.index] || ''}
                  onChange={(e) => setBlankInputs((p) => ({ ...p, [b.index]: e.target.value }))}
                  placeholder={`Nhập câu trả lời cho ô #${b.index}…`}
                />
                {b.acceptable_answers.length > 0 && (
                  <span className="t-small t-muted">Đáp án: {b.acceptable_answers.join(' / ')}</span>
                )}
              </div>
            ))}
          </div>
        )}

        {draft.question_type === 'SHORT_ANSWER' && (
          <div className="qd-preview-essay">
            <textarea
              className="t-input"
              rows={4}
              value={essayInput}
              onChange={(e) => setEssayInput(e.target.value)}
              placeholder="Vùng học viên nhập bài tự luận…"
            />
            {draft.sample_answer && (
              <div className="qd-preview-answer-key">
                <strong>Gợi ý chấm / Đáp án mẫu:</strong> <MathText text={draft.sample_answer} />
              </div>
            )}
          </div>
        )}

        {draft.explanation && (
          <div className="m-semantic-notice" data-tone="info" style={{ padding: 12, marginTop: 8 }}>
            <strong>Lời giải / Giải thích:</strong>
            <div style={{ marginTop: 4 }}><MathText text={draft.explanation} /></div>
          </div>
        )}
      </div>
    </div>
  );
};
