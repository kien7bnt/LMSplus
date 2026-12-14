/**
 * LMSPLUS Lesson Studio & Question Bank — Chuẩn hóa, bảo mật đáp án và chấm điểm tự động cho:
 *  1. Ngân hàng câu hỏi (8 dạng: SINGLE_CHOICE, MULTIPLE_CHOICE, TRUE_FALSE, FILL_BLANK, SHORT_ANSWER, ORDERING, MATCHING, QUESTION_GROUP)
 *  2. Câu hỏi tương tác theo mốc thời gian trên Video (video_quiz_markers)
 *  3. Khối Quiz độc lập trong bài học & Đề thi (block_type = 'quiz', class_exams)
 *
 * Nguyên tắc bảo mật bắt buộc:
 *  - KHÔNG BAO GIỜ gửi answer_key, is_correct, correct_pairs, correct_sentence, correct_feedback, wrong_feedback xuống học viên trước khi nộp bài.
 *  - Sau khi nộp bài, chỉ trả về đáp án đúng / lời giải nếu giảng viên bật show_answer_after_submit / show_explanation.
 */

import crypto from 'node:crypto';
import { sanitizeExternalHttpUrl } from '../common/security.mjs';

export const QUESTION_TYPES = [
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'FILL_BLANK',
  'SHORT_ANSWER',
  'ORDERING',
  'MATCHING',
  'QUESTION_GROUP',
];

export const CHILD_QUESTION_TYPES = QUESTION_TYPES.filter((t) => t !== 'QUESTION_GROUP');

export const MARKER_BEHAVIORS = ['PAUSE_AND_ASK', 'PAUSE_OPTIONAL', 'INFO_ONLY'];

export const QUIZ_KINDS = ['PRE_LESSON', 'MID_LESSON', 'POST_LESSON', 'QUICK_CHECK', 'PRACTICE'];

export const BLOOM_LEVELS = ['REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE'];

export const QUESTION_DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD', 'VERY_HARD'];

function sanitizeLiSnapshot(rawSnap) {
  if (!rawSnap || typeof rawSnap !== 'object' || Array.isArray(rawSnap)) return undefined;
  const cleanChildMap = {};
  if (rawSnap.children && typeof rawSnap.children === 'object' && !Array.isArray(rawSnap.children)) {
    for (const [cid, cmap] of Object.entries(rawSnap.children).slice(0, 30)) {
      if (!cid || !cmap || typeof cmap !== 'object') continue;
      cleanChildMap[String(cid).slice(0, 64)] = {
        mapping_version: cmap.mapping_version ?? null,
        primary_kc_id: cmap.primary_kc_id ? String(cmap.primary_kc_id).slice(0, 64) : null,
        primary_kc_stable_key: cmap.primary_kc_stable_key ? String(cmap.primary_kc_stable_key).slice(0, 128) : null,
        related_kc_ids: Array.isArray(cmap.related_kc_ids)
          ? cmap.related_kc_ids.slice(0, 10).map((x) => String(x).slice(0, 64))
          : [],
        dimensions: cmap.dimensions && typeof cmap.dimensions === 'object' && !Array.isArray(cmap.dimensions) ? cmap.dimensions : {},
      };
    }
  }
  return {
    profile_id: rawSnap.profile_id ? String(rawSnap.profile_id).slice(0, 64) : null,
    profile_version_id: rawSnap.profile_version_id ? String(rawSnap.profile_version_id).slice(0, 64) : null,
    taxonomy_id: rawSnap.taxonomy_id ? String(rawSnap.taxonomy_id).slice(0, 64) : null,
    question_version: Number.isFinite(Number(rawSnap.question_version)) ? Number(rawSnap.question_version) : 1,
    difficulty: rawSnap.difficulty ? String(rawSnap.difficulty).slice(0, 24) : null,
    bloom_level: rawSnap.bloom_level ? String(rawSnap.bloom_level).slice(0, 24) : null,
    mapping_version: rawSnap.mapping_version ?? null,
    primary_kc_id: rawSnap.primary_kc_id ? String(rawSnap.primary_kc_id).slice(0, 64) : null,
    primary_kc_stable_key: rawSnap.primary_kc_stable_key ? String(rawSnap.primary_kc_stable_key).slice(0, 128) : null,
    related_kc_ids: Array.isArray(rawSnap.related_kc_ids)
      ? rawSnap.related_kc_ids.slice(0, 10).map((x) => String(x).slice(0, 64))
      : [],
    dimensions: rawSnap.dimensions && typeof rawSnap.dimensions === 'object' && !Array.isArray(rawSnap.dimensions) ? rawSnap.dimensions : {},
    children: cleanChildMap,
  };
}

export const ALLOWED_DIRECT_VIDEO_DOMAINS = new Set([
  'storage.googleapis.com',
  'commondatastorage.googleapis.com',
  'interactive-examples.mdn.mozilla.net',
  'upload.wikimedia.org',
  'cdn.lmsplus.edu.vn',
  'media.lmsplus.edu.vn',
]);

export const ALLOWED_EMBED_DOMAINS = new Map([
  ['www.geogebra.org', 'GEOGEBRA'],
  ['geogebra.org', 'GEOGEBRA'],
  ['phet.colorado.edu', 'PHET'],
  ['www.desmos.com', 'DESMOS'],
  ['desmos.com', 'DESMOS'],
  ['www.youtube-nocookie.com', 'YOUTUBE'],
]);

export class QuizValidationError extends Error {
  constructor(message) {
    super(message);
    this.code = 'INVALID_QUIZ_SPEC';
  }
}

const cleanStr = (v, max, label, required = false) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new QuizValidationError(`Thiếu ${label}.`);
    return '';
  }
  const s = String(v).trim();
  if (s.length > max) throw new QuizValidationError(`${label} vượt quá ${max} ký tự.`);
  if (required && !s) throw new QuizValidationError(`Thiếu ${label}.`);
  return s;
};

const VALID_MEDIA_TYPES = new Set(['text', 'image', 'audio', 'video']);

/** Chuẩn hóa đường dẫn media câu hỏi: bỏ token ?st=... tạm thời và chặn SVG/JS XSS. */
export function sanitizeMediaUrlForStorage(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.slice(0, 150_000);
  }
  const qmMatch = trimmed.match(/^(\/api\/v1\/teaching\/banks\/question-media\/[A-Za-z0-9_-]+)(?:\?.*)?$/);
  if (qmMatch) return qmMatch[1];
  const checked = sanitizeExternalHttpUrl(trimmed, { allowRelative: true });
  return checked.ok && checked.url ? checked.url.slice(0, 2048) : null;
}

function normalizeMediaType(rawType, mediaUrl) {
  const lower = String(rawType || '').trim().toLowerCase();
  if (VALID_MEDIA_TYPES.has(lower)) return lower;
  if (!mediaUrl) return 'text';
  if (/\.(mp3|wav|ogg|m4a|aac|flac)(\?.*)?$/i.test(mediaUrl)) return 'audio';
  if (/\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(mediaUrl) || /youtube\.com|youtu\.be/i.test(mediaUrl)) return 'video';
  return 'image';
}

function normalizeMediaItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .map((m) => {
      if (!m || typeof m !== 'object') return null;
      const url = sanitizeMediaUrlForStorage(m.url);
      if (!url) return null;
      return {
        url,
        media_type: normalizeMediaType(m.media_type, url),
        caption: cleanStr(m.caption, 300, 'chú thích phương tiện'),
      };
    })
    .filter(Boolean)
    .slice(0, 10);
}

/** Tách các cụm [đáp_án] khỏi câu hỏi Điền khuyết. */
export function extractFillBlankMarkers(promptText) {
  const matches = String(promptText || '').match(/\[([^\]]+)\]/g) || [];
  return matches.map((m, idx) => {
    const val = m.replace(/^\[|\]$/g, '').trim();
    return {
      index: idx + 1,
      acceptable_answers: val ? [val] : [],
    };
  });
}

/** Che đáp án trong câu hỏi Điền khuyết khi gửi xuống học viên. */
export function maskFillBlankPrompt(promptText) {
  let n = 0;
  return String(promptText || '').replace(/\[([^\]]+)\]/g, () => {
    n += 1;
    return `[ ...${n}... ]`;
  });
}

/** Phân tích dữ liệu Sắp xếp từ / câu từ chuỗi có dấu "/" hoặc mảng tokens có sẵn. */
export function parseOrderingPromptData(rawPrompt, fallbackSentence = '') {
  let text = String(rawPrompt || '').trim();
  let extracted = String(fallbackSentence || '').trim();
  const braceMatch = text.match(/\{([^{}\r\n]+)\}/);
  if (braceMatch && braceMatch[1]?.trim()) {
    extracted = braceMatch[1].trim();
    text = text.replace(/\{[^{}\r\n]+\}/g, '').trim();
  }
  const cleanLineText = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^[._…/\-\s]+$/.test(l))
    .map((l) => l.replace(/^\s*#\s*/, '').replace(/^\s*\/+\s*|\s*\/+\s*$/g, '').trim())
    .filter(Boolean)
    .join(' / ');
  const items = cleanLineText
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    items,
    correct_sentence: extracted,
  };
}

/**
 * Chuẩn hóa đặc tả một câu hỏi (dùng cho Ngân hàng câu hỏi, Video Marker, Quiz Block và Đề thi).
 */
export function normalizeQuestionSpec(raw, prefix = 'Câu hỏi', { allowGroup = true } = {}) {
  if (!raw || typeof raw !== 'object') {
    throw new QuizValidationError(`${prefix}: dữ liệu câu hỏi không hợp lệ.`);
  }
  const questionType = String(raw.question_type || 'SINGLE_CHOICE').toUpperCase();
  if (!QUESTION_TYPES.includes(questionType)) {
    throw new QuizValidationError(`${prefix}: dạng câu hỏi "${questionType}" không được hỗ trợ.`);
  }
  if (!allowGroup && questionType === 'QUESTION_GROUP') {
    throw new QuizValidationError(`${prefix}: không hỗ trợ lồng Câu hỏi chùm bên trong một câu chùm khác.`);
  }

  const id =
    typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id)
      ? raw.id
      : `q_${crypto.randomBytes(5).toString('hex')}`;
  const questionId =
    typeof raw.question_id === 'string' && raw.question_id.trim() ? raw.question_id.trim().slice(0, 64) : null;
  const promptLabel = questionType === 'QUESTION_GROUP' ? `${prefix}: đoạn văn / ngữ cảnh dùng chung` : `${prefix}: nội dung câu hỏi`;
  const promptMaxLen = questionType === 'QUESTION_GROUP' ? 12000 : 3000;
  const prompt = cleanStr(raw.prompt ?? raw.question ?? raw.context_text, promptMaxLen, promptLabel, true);
  const pointsNum = Number(raw.points ?? 1);
  if (!Number.isFinite(pointsNum) || pointsNum < 0 || pointsNum > 100) {
    throw new QuizValidationError(`${prefix}: điểm số phải từ 0 đến 100.`);
  }
  let points = Math.round(pointsNum * 100) / 100;
  const explanation = cleanStr(raw.explanation, 3000, `${prefix}: giải thích`);
  const correctFeedback = cleanStr(raw.correct_feedback, 1000, `${prefix}: phản hồi khi đúng`);
  const wrongFeedback = cleanStr(raw.wrong_feedback, 1000, `${prefix}: phản hồi khi sai`);
  const mediaUrl = sanitizeMediaUrlForStorage(raw.media_url);
  const mediaType = normalizeMediaType(raw.media_type, mediaUrl);
  const mediaItems = normalizeMediaItems(raw.media_items);

  let options = [];
  let answerKey = {};
  let childQuestions = [];
  const rawKey = raw.answer_key && typeof raw.answer_key === 'object' ? raw.answer_key : {};

  if (questionType === 'SINGLE_CHOICE' || questionType === 'MULTIPLE_CHOICE') {
    if (!Array.isArray(raw.options) || raw.options.length < 2 || raw.options.length > 8) {
      throw new QuizValidationError(`${prefix}: cần từ 2 đến 8 phương án trả lời.`);
    }
    const seenOpt = new Set();
    const keyCorrectList = Array.isArray(rawKey.correct_option_ids)
      ? rawKey.correct_option_ids
      : Array.isArray(rawKey.option_ids)
        ? rawKey.option_ids
        : typeof rawKey.option_id === 'string' && rawKey.option_id
          ? [rawKey.option_id]
          : [];
    options = raw.options.map((o, idx) => {
      if (!o || typeof o !== 'object') throw new QuizValidationError(`${prefix}: phương án #${idx + 1} không hợp lệ.`);
      let optId =
        typeof o.id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(o.id) ? o.id : `opt_${idx + 1}`;
      if (seenOpt.has(optId)) optId = `opt_${idx + 1}_${crypto.randomBytes(2).toString('hex')}`;
      seenOpt.add(optId);
      const optMediaUrl = sanitizeMediaUrlForStorage(o.media_url);
      const optText = cleanStr(o.text, 800, `${prefix}: nội dung phương án #${idx + 1}`, !optMediaUrl);
      const isCorrect = Boolean(o.is_correct) || keyCorrectList.includes(optId);
      return {
        id: optId,
        text: optText,
        is_correct: isCorrect,
        feedback: cleanStr(o.feedback, 500, `${prefix}: phản hồi phương án`),
        ...(optMediaUrl ? { media_url: optMediaUrl, media_type: normalizeMediaType(o.media_type, optMediaUrl) } : {}),
      };
    });
    const correctIds = options.filter((o) => o.is_correct).map((o) => o.id);
    if (correctIds.length === 0) {
      throw new QuizValidationError(`${prefix}: cần chọn ít nhất 1 đáp án đúng.`);
    }
    if (questionType === 'SINGLE_CHOICE' && correctIds.length > 1) {
      const first = correctIds[0];
      options = options.map((o) => ({ ...o, is_correct: o.id === first }));
      answerKey = { correct_option_ids: [first] };
    } else {
      answerKey = { correct_option_ids: correctIds };
    }
  } else if (questionType === 'TRUE_FALSE') {
    let boolAns = true;
    if (typeof rawKey.boolean_answer === 'boolean') {
      boolAns = rawKey.boolean_answer;
    } else if (typeof rawKey.value === 'boolean') {
      boolAns = rawKey.value;
    } else if (Array.isArray(rawKey.correct_option_ids) && rawKey.correct_option_ids.length > 0) {
      boolAns = rawKey.correct_option_ids[0] === 'true';
    } else if (Array.isArray(raw.options)) {
      const tOpt = raw.options.find((o) => o && (o.id === 'true' || /^đúng$/i.test(String(o.text || '').trim())));
      const fOpt = raw.options.find((o) => o && (o.id === 'false' || /^sai$/i.test(String(o.text || '').trim())));
      if (fOpt && fOpt.is_correct && !(tOpt && tOpt.is_correct)) boolAns = false;
    }
    const rawTrueText = Array.isArray(raw.options) && raw.options[0]?.text ? cleanStr(raw.options[0].text, 300, `${prefix}: nhãn Đúng`) : 'Đúng';
    const rawFalseText = Array.isArray(raw.options) && raw.options[1]?.text ? cleanStr(raw.options[1].text, 300, `${prefix}: nhãn Sai`) : 'Sai';
    options = [
      { id: 'true', text: rawTrueText || 'Đúng', is_correct: boolAns, feedback: '' },
      { id: 'false', text: rawFalseText || 'Sai', is_correct: !boolAns, feedback: '' },
    ];
    answerKey = { correct_option_ids: [boolAns ? 'true' : 'false'], boolean_answer: boolAns };
  } else if (questionType === 'FILL_BLANK') {
    const promptMarkers = extractFillBlankMarkers(prompt);
    const rawBlanks = Array.isArray(rawKey.blanks) ? rawKey.blanks : [];
    let normalizedBlanks = [];
    if (promptMarkers.length > 0) {
      normalizedBlanks = promptMarkers.map((marker, idx) => {
        const fromInput = rawBlanks[idx];
        const rawList = Array.isArray(fromInput?.acceptable_answers)
          ? fromInput.acceptable_answers
          : Array.isArray(fromInput?.accepted_texts)
            ? fromInput.accepted_texts
            : marker.acceptable_answers;
        const answers = rawList
          .map((s) => cleanStr(s, 300, `${prefix}: đáp án ô trống #${idx + 1}`))
          .filter(Boolean);
        return {
          index: idx + 1,
          acceptable_answers: answers.length > 0 ? Array.from(new Set(answers)) : marker.acceptable_answers,
        };
      });
    } else if (rawBlanks.length > 0) {
      normalizedBlanks = rawBlanks
        .map((b, idx) => {
          const answers = (Array.isArray(b?.acceptable_answers) ? b.acceptable_answers : [])
            .map((s) => cleanStr(s, 300, `${prefix}: đáp án ô trống #${idx + 1}`))
            .filter(Boolean);
          return { index: idx + 1, acceptable_answers: Array.from(new Set(answers)) };
        })
        .filter((b) => b.acceptable_answers.length > 0);
    }

    const rawAccepted = Array.isArray(rawKey.accepted_texts)
      ? rawKey.accepted_texts
      : Array.isArray(rawKey.accepted)
        ? rawKey.accepted
        : typeof raw.accepted_text === 'string'
          ? raw.accepted_text.split('|')
          : [];
    const acceptedTexts =
      normalizedBlanks.length === 1
        ? normalizedBlanks[0].acceptable_answers
        : normalizedBlanks.length > 1
          ? normalizedBlanks.map((b) => b.acceptable_answers[0]).filter(Boolean)
          : rawAccepted.map((s) => cleanStr(s, 300, `${prefix}: đáp án điền khuyết`)).filter(Boolean);

    if (acceptedTexts.length === 0 || normalizedBlanks.some((b) => b.acceptable_answers.length === 0)) {
      throw new QuizValidationError(`${prefix}: câu hỏi điền khuyết cần ít nhất 1 đáp án chấp nhận cho mỗi ô trống.`);
    }
    answerKey = {
      accepted_texts: acceptedTexts,
      blanks: normalizedBlanks.length > 0 ? normalizedBlanks : [{ index: 1, acceptable_answers: acceptedTexts }],
      case_sensitive: Boolean(rawKey.case_sensitive),
    };
  } else if (questionType === 'ORDERING') {
    const parsedFromStem = parseOrderingPromptData(prompt, rawKey.correct_sentence || raw.correct_sentence || '');
    const explicitItems = Array.isArray(rawKey.ordering_items)
      ? rawKey.ordering_items.map((x) => cleanStr(x, 200, `${prefix}: từ / cụm từ sắp xếp`)).filter(Boolean)
      : [];
    const orderingItems = explicitItems.length >= 2 ? explicitItems : parsedFromStem.items;
    const correctSentence = cleanStr(
      rawKey.correct_sentence ?? raw.correct_sentence ?? parsedFromStem.correct_sentence,
      1500,
      `${prefix}: câu hoàn chỉnh đúng`,
      true
    );
    const finalItems =
      orderingItems.length >= 2
        ? orderingItems
        : correctSentence.split(/\s+/).filter(Boolean);
    if (finalItems.length < 2) {
      throw new QuizValidationError(`${prefix}: câu hỏi sắp xếp cần tối thiểu 2 từ / cụm từ tách rời.`);
    }
    answerKey = {
      ordering_items: finalItems,
      correct_sentence: correctSentence,
      case_sensitive: Boolean(rawKey.case_sensitive),
    };
  } else if (questionType === 'MATCHING') {
    const md = raw.matching_data && typeof raw.matching_data === 'object' ? raw.matching_data : rawKey;
    const rawLeft = Array.isArray(md.left_items) ? md.left_items : [];
    const rawRight = Array.isArray(md.right_items) ? md.right_items : [];
    const rawPairs = Array.isArray(md.correct_pairs) ? md.correct_pairs : [];

    const seenL = new Set();
    const leftItems = rawLeft
      .map((item, idx) => {
        if (!item || typeof item !== 'object') return null;
        let itemId = typeof item.id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(item.id) ? item.id : `L${idx + 1}`;
        if (seenL.has(itemId)) itemId = `L${idx + 1}_${crypto.randomBytes(2).toString('hex')}`;
        seenL.add(itemId);
        const itemMedia = sanitizeMediaUrlForStorage(item.media_url);
        const itemText = cleanStr(item.text, 800, `${prefix}: vế trái A${idx + 1}`, !itemMedia);
        return {
          id: itemId,
          text: itemText,
          ...(itemMedia ? { media_url: itemMedia, media_type: normalizeMediaType(item.media_type, itemMedia) } : {}),
        };
      })
      .filter(Boolean);

    const seenR = new Set();
    const rightItems = rawRight
      .map((item, idx) => {
        if (!item || typeof item !== 'object') return null;
        let itemId = typeof item.id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(item.id) ? item.id : `R${idx + 1}`;
        if (seenR.has(itemId)) itemId = `R${idx + 1}_${crypto.randomBytes(2).toString('hex')}`;
        seenR.add(itemId);
        const itemMedia = sanitizeMediaUrlForStorage(item.media_url);
        const itemText = cleanStr(item.text, 800, `${prefix}: vế phải B${idx + 1}`, !itemMedia);
        return {
          id: itemId,
          text: itemText,
          ...(itemMedia ? { media_url: itemMedia, media_type: normalizeMediaType(item.media_type, itemMedia) } : {}),
        };
      })
      .filter(Boolean);

    if (leftItems.length < 2 || rightItems.length < 2) {
      throw new QuizValidationError(`${prefix}: câu hỏi ghép đôi cần ít nhất 2 mục ở Cột A và 2 mục ở Cột B.`);
    }

    const leftIds = new Set(leftItems.map((i) => i.id));
    const rightIds = new Set(rightItems.map((i) => i.id));
    const usedL = new Set();
    const usedR = new Set();
    const correctPairs = [];
    for (const p of rawPairs) {
      if (!p || typeof p !== 'object') continue;
      const lid = String(p.left_id || '').trim();
      const rid = String(p.right_id || '').trim();
      if (!leftIds.has(lid) || !rightIds.has(rid)) continue;
      if (usedL.has(lid) || usedR.has(rid)) continue;
      usedL.add(lid);
      usedR.add(rid);
      correctPairs.push({ left_id: lid, right_id: rid });
    }
    if (correctPairs.length === 0) {
      throw new QuizValidationError(`${prefix}: cần thiết lập ít nhất 1 cặp nối đáp án đúng giữa Cột A và Cột B.`);
    }
    answerKey = {
      left_items: leftItems,
      right_items: rightItems,
      correct_pairs: correctPairs,
    };
  } else if (questionType === 'QUESTION_GROUP') {
    const rawChildren = Array.isArray(raw.child_questions)
      ? raw.child_questions
      : Array.isArray(raw.questions)
        ? raw.questions
        : Array.isArray(rawKey.child_questions)
          ? rawKey.child_questions
          : [];
    if (rawChildren.length === 0 || rawChildren.length > 30) {
      throw new QuizValidationError(`${prefix}: câu hỏi chùm cần từ 1 đến 30 câu hỏi con.`);
    }
    childQuestions = rawChildren.map((child, idx) =>
      normalizeQuestionSpec(
        {
          ...child,
          id: typeof child?.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(child.id) ? child.id : `${id}_c${idx + 1}`,
        },
        `${prefix} · Câu con #${idx + 1}`,
        { allowGroup: false }
      )
    );
    const totalChildPoints = Math.round(childQuestions.reduce((s, cq) => s + Number(cq.points || 0), 0) * 100) / 100;
    points = totalChildPoints > 0 ? totalChildPoints : points;
    const groupTitle = cleanStr(raw.group_title ?? raw.title ?? rawKey.group_title, 300, `${prefix}: tiêu đề câu chùm`);
    answerKey = {
      group_title: groupTitle,
      child_count: childQuestions.length,
    };
  } else if (questionType === 'SHORT_ANSWER') {
    if (pointsNum <= 0) {
      throw new QuizValidationError(`${prefix}: câu hỏi tự luận bắt buộc phải có điểm số lớn hơn 0.`);
    }
    const keywords = (Array.isArray(rawKey.keywords) ? rawKey.keywords : [])
      .map((s) => cleanStr(s, 200, `${prefix}: từ khóa`))
      .filter(Boolean);
    const acceptedTexts = (Array.isArray(rawKey.accepted_texts) ? rawKey.accepted_texts : [])
      .map((s) => cleanStr(s, 500, `${prefix}: đáp án mẫu`))
      .filter(Boolean);
    const sampleAnswer = cleanStr(rawKey.sample_answer, 2000, `${prefix}: gợi ý đáp án`);
    const manualReview =
      rawKey.manual_review !== undefined
        ? Boolean(rawKey.manual_review)
        : keywords.length === 0 && acceptedTexts.length === 0;
    answerKey = {
      keywords,
      accepted_texts: acceptedTexts,
      sample_answer: sampleAnswer,
      manual_review: manualReview,
    };
  }

  const bloomRaw = typeof raw.bloom_level === 'string' ? raw.bloom_level.trim().toUpperCase() : '';
  const bloomLevel = BLOOM_LEVELS.includes(bloomRaw) ? bloomRaw : null;
  const diffRaw = typeof raw.difficulty === 'string' ? raw.difficulty.trim().toUpperCase() : '';
  const difficulty = QUESTION_DIFFICULTIES.includes(diffRaw) ? diffRaw : null;
  const qVerNum = Number(raw.question_version ?? raw.current_version);
  const questionVersion = Number.isFinite(qVerNum) && qVerNum >= 1 ? Math.floor(qVerNum) : null;
  const liSnapshot = sanitizeLiSnapshot(raw.li_snapshot);

  return {
    id,
    question_id: questionId,
    question_type: questionType,
    prompt,
    options,
    answer_key: answerKey,
    points,
    explanation,
    correct_feedback: correctFeedback,
    wrong_feedback: wrongFeedback,
    ...(difficulty ? { difficulty } : {}),
    ...(bloomLevel ? { bloom_level: bloomLevel } : {}),
    ...(questionVersion ? { question_version: questionVersion } : {}),
    ...(liSnapshot ? { li_snapshot: liSnapshot } : {}),
    ...(mediaUrl ? { media_url: mediaUrl, media_type: mediaType } : {}),
    ...(mediaItems.length > 0 ? { media_items: mediaItems } : {}),
    ...(childQuestions.length > 0 ? { child_questions: childQuestions } : {}),
  };
}

/**
 * Gỡ toàn bộ thông tin đáp án & chấm điểm nhạy cảm trước khi trả về cho Học viên.
 */
export function stripQuestionForStudent(question, { revealAnswer = false, revealExplanation = false } = {}) {
  if (!question || typeof question !== 'object') return null;
  const key = question.answer_key || {};
  const qType = question.question_type;
  const out = {
    id: question.id,
    question_id: question.question_id || null,
    question_type: qType,
    prompt:
      qType === 'FILL_BLANK' && !revealAnswer && /\[([^\]]+)\]/.test(String(question.prompt || ''))
        ? maskFillBlankPrompt(question.prompt)
        : question.prompt,
    points: Number(question.points ?? 1),
    options: Array.isArray(question.options)
      ? question.options.map((o) => ({
          id: o.id,
          text: o.text,
          ...(o.media_url ? { media_url: o.media_url, media_type: o.media_type || 'image' } : {}),
          ...(revealAnswer ? { is_correct: Boolean(o.is_correct) } : {}),
        }))
      : [],
    ...(question.media_url ? { media_url: question.media_url, media_type: question.media_type || 'image' } : {}),
    ...(Array.isArray(question.media_items) && question.media_items.length > 0 ? { media_items: question.media_items } : {}),
  };
  if (qType === 'FILL_BLANK') {
    const markerCnt = extractFillBlankMarkers(question.prompt).length;
    out.blank_count = Array.isArray(key.blanks) && key.blanks.length > 0 ? key.blanks.length : markerCnt || 1;
  } else if (qType === 'ORDERING') {
    out.ordering_items = Array.isArray(key.ordering_items)
      ? key.ordering_items
      : parseOrderingPromptData(question.prompt).items;
  } else if (qType === 'MATCHING') {
    out.matching_data = {
      left_items: Array.isArray(key.left_items) ? key.left_items : [],
      right_items: Array.isArray(key.right_items) ? key.right_items : [],
    };
  } else if (qType === 'QUESTION_GROUP') {
    out.group_title = key.group_title || question.group_title || '';
    const children = Array.isArray(question.child_questions) ? question.child_questions : [];
    out.child_questions = children
      .map((cq) => stripQuestionForStudent(cq, { revealAnswer, revealExplanation }))
      .filter(Boolean);
  }
  if (revealAnswer) {
    out.correct_answer = publicCorrectAnswer(question);
  }
  if (revealExplanation && question.explanation) {
    out.explanation = question.explanation;
  }
  return out;
}

export function publicCorrectAnswer(question) {
  const key = question.answer_key || {};
  switch (question.question_type) {
    case 'SINGLE_CHOICE':
    case 'MULTIPLE_CHOICE':
    case 'TRUE_FALSE':
      return {
        correct_option_ids:
          key.correct_option_ids ||
          (question.options || []).filter((o) => o.is_correct).map((o) => o.id),
      };
    case 'FILL_BLANK':
      return {
        accepted_texts: key.accepted_texts || [],
        blanks: Array.isArray(key.blanks) ? key.blanks : [],
      };
    case 'ORDERING':
      return {
        correct_sentence: key.correct_sentence || '',
        ordering_items: key.ordering_items || [],
      };
    case 'MATCHING':
      return {
        correct_pairs: key.correct_pairs || [],
      };
    case 'QUESTION_GROUP': {
      const childAnswers = {};
      for (const cq of question.child_questions || []) {
        childAnswers[cq.id] = publicCorrectAnswer(cq);
      }
      return { children: childAnswers };
    }
    case 'SHORT_ANSWER':
      return {
        sample_answer: key.sample_answer || (key.accepted_texts && key.accepted_texts[0]) || '',
        keywords: key.keywords || [],
      };
    default:
      return {};
  }
}

const normText = (s, caseSensitive = false) => {
  const collapsed = String(s ?? '').trim().replace(/\s+/g, ' ');
  return caseSensitive ? collapsed : collapsed.toLowerCase();
};

const normMathText = (s, caseSensitive = false) => {
  let t = String(s ?? '').trim();
  if (t.startsWith('$$') && t.endsWith('$$') && t.length > 4) t = t.slice(2, -2);
  else if (t.startsWith('$') && t.endsWith('$') && t.length > 2) t = t.slice(1, -1);
  else if (t.startsWith('\\(') && t.endsWith('\\)') && t.length > 4) t = t.slice(2, -2);
  else if (t.startsWith('\\[') && t.endsWith('\\]') && t.length > 4) t = t.slice(2, -2);
  t = t.trim().replace(/\s*([{}^_=+\-*/()])\s*/g, '$1').replace(/\s+/g, ' ');
  return caseSensitive ? t : t.toLowerCase();
};

function matchesSingleBlankValue(userText, acceptedList, caseSensitive) {
  const textAns = String(userText ?? '').trim();
  if (!textAns) return false;
  const candidate = normText(textAns, caseSensitive);
  const accepted = (acceptedList || []).map((t) => normText(t, caseSensitive));
  if (accepted.includes(candidate)) return true;
  if (textAns.includes('$') || textAns.includes('\\') || (acceptedList || []).some((t) => /[$\\]/.test(String(t)))) {
    const candidateMath = normMathText(textAns, caseSensitive);
    const acceptedMath = (acceptedList || []).map((t) => normMathText(t, caseSensitive));
    return Boolean(candidateMath) && acceptedMath.includes(candidateMath);
  }
  return false;
}

/**
 * Chấm điểm câu trả lời của học viên cho một câu hỏi.
 * @returns {{ is_correct: boolean, grading_status: 'GRADED'|'PENDING_REVIEW', earned_points: number, max_points: number, feedback: string, normalized_response: object }}
 */
export function gradeQuestionResponse(question, rawResponse = {}) {
  const qType = question.question_type;
  const maxPoints = Number(question.points ?? 1);
  const key = question.answer_key || {};

  if (qType === 'SINGLE_CHOICE' || qType === 'TRUE_FALSE') {
    const rawBool =
      typeof rawResponse.boolean_answer === 'boolean'
        ? rawResponse.boolean_answer
        : typeof rawResponse.value === 'boolean'
          ? rawResponse.value
          : undefined;
    const boolShortcut = typeof rawBool === 'boolean' ? (rawBool ? 'true' : 'false') : undefined;
    const selectedId = String(
      rawResponse.selected_option_id ??
        rawResponse.option_id ??
        boolShortcut ??
        (Array.isArray(rawResponse.selected_option_ids) ? rawResponse.selected_option_ids[0] : undefined) ??
        (Array.isArray(rawResponse.option_ids) ? rawResponse.option_ids[0] : '') ??
        ''
    ).trim();
    const correctIds =
      key.correct_option_ids || (question.options || []).filter((o) => o.is_correct).map((o) => o.id);
    const isCorrect = Boolean(selectedId) && correctIds.includes(selectedId);
    const pickedOpt = (question.options || []).find((o) => o.id === selectedId);
    const feedback =
      (pickedOpt && pickedOpt.feedback) ||
      (isCorrect
        ? question.correct_feedback || 'Chính xác! Bạn đã chọn đúng đáp án.'
        : question.wrong_feedback || 'Chưa chính xác. Hãy xem lại nội dung vừa học nhé.');
    return {
      is_correct: isCorrect,
      grading_status: 'GRADED',
      earned_points: isCorrect ? maxPoints : 0,
      max_points: maxPoints,
      feedback,
      normalized_response: { selected_option_id: selectedId },
    };
  }

  if (qType === 'MULTIPLE_CHOICE') {
    const rawList = Array.isArray(rawResponse.selected_option_ids)
      ? rawResponse.selected_option_ids
      : Array.isArray(rawResponse.option_ids)
        ? rawResponse.option_ids
        : [];
    const selected = Array.from(
      new Set(
        rawList
          .map((x) => String(x).trim())
          .filter(Boolean)
      )
    ).sort();
    const correct = Array.from(
      new Set(
        (key.correct_option_ids || (question.options || []).filter((o) => o.is_correct).map((o) => o.id)).map((x) =>
          String(x).trim()
        )
      )
    ).sort();
    const isCorrect =
      selected.length === correct.length && selected.every((val, idx) => val === correct[idx]);
    return {
      is_correct: isCorrect,
      grading_status: 'GRADED',
      earned_points: isCorrect ? maxPoints : 0,
      max_points: maxPoints,
      feedback: isCorrect
        ? question.correct_feedback || 'Chính xác! Bạn đã chọn đầy đủ các phương án đúng.'
        : question.wrong_feedback || 'Chưa đầy đủ hoặc có phương án chưa đúng.',
      normalized_response: { selected_option_ids: selected },
    };
  }

  if (qType === 'FILL_BLANK') {
    const caseSensitive = Boolean(key.case_sensitive);
    const structuredBlanks = Array.isArray(key.blanks) && key.blanks.length > 0 ? key.blanks : null;
    if (structuredBlanks && structuredBlanks.length > 1) {
      const respArr = Array.isArray(rawResponse.blank_answers)
        ? rawResponse.blank_answers.map((v) => String(v ?? '').trim())
        : typeof rawResponse.text === 'string' && rawResponse.text.trim()
          ? rawResponse.text.split('|').map((v) => v.trim())
          : [];
      let correctCount = 0;
      for (let i = 0; i < structuredBlanks.length; i += 1) {
        if (matchesSingleBlankValue(respArr[i] || '', structuredBlanks[i].acceptable_answers || [], caseSensitive)) {
          correctCount += 1;
        }
      }
      const isCorrect = correctCount === structuredBlanks.length;
      return {
        is_correct: isCorrect,
        grading_status: 'GRADED',
        earned_points: isCorrect ? maxPoints : 0,
        max_points: maxPoints,
        feedback: isCorrect
          ? question.correct_feedback || `Chính xác tất cả ${structuredBlanks.length} ô trống!`
          : question.wrong_feedback || `Đúng ${correctCount}/${structuredBlanks.length} ô trống.`,
        normalized_response: { blank_answers: structuredBlanks.map((_, idx) => respArr[idx] || '') },
      };
    }

    const firstVal = Array.isArray(rawResponse.blank_answers) && rawResponse.blank_answers.length > 0
      ? String(rawResponse.blank_answers[0] ?? '').trim()
      : String(rawResponse.text ?? '').trim();
    const acceptedList = structuredBlanks?.[0]?.acceptable_answers?.length
      ? structuredBlanks[0].acceptable_answers
      : (key.accepted_texts || []);
    const isCorrect = matchesSingleBlankValue(firstVal, acceptedList, caseSensitive);
    return {
      is_correct: isCorrect,
      grading_status: 'GRADED',
      earned_points: isCorrect ? maxPoints : 0,
      max_points: maxPoints,
      feedback: isCorrect
        ? question.correct_feedback || 'Chính xác!'
        : question.wrong_feedback || 'Đáp án điền vào chưa khớp.',
      normalized_response: { text: firstVal, blank_answers: [firstVal] },
    };
  }

  if (qType === 'ORDERING') {
    const orderedItems = Array.isArray(rawResponse.ordered_items)
      ? rawResponse.ordered_items.map((x) => String(x ?? '').trim()).filter(Boolean)
      : [];
    const joinedText = orderedItems.length > 0 ? orderedItems.join(' ') : String(rawResponse.text ?? '').trim();
    const caseSensitive = Boolean(key.case_sensitive);
    const expected = normText(key.correct_sentence || (key.ordering_items || []).join(' '), caseSensitive);
    const candidate = normText(joinedText, caseSensitive);
    const isCorrect = Boolean(candidate) && Boolean(expected) && candidate === expected;
    return {
      is_correct: isCorrect,
      grading_status: 'GRADED',
      earned_points: isCorrect ? maxPoints : 0,
      max_points: maxPoints,
      feedback: isCorrect
        ? question.correct_feedback || 'Chính xác! Thứ tự các từ / cụm từ hoàn toàn đúng.'
        : question.wrong_feedback || 'Thứ tự sắp xếp chưa chính xác.',
      normalized_response: { ordered_items: orderedItems, text: joinedText },
    };
  }

  if (qType === 'MATCHING') {
    const correctPairs = Array.isArray(key.correct_pairs) ? key.correct_pairs : [];
    const correctSet = new Set(correctPairs.map((p) => `${p.left_id}::${p.right_id}`));
    const rawPairs = Array.isArray(rawResponse.pairs) ? rawResponse.pairs : [];
    const usedL = new Set();
    const usedR = new Set();
    const cleanPairs = [];
    for (const p of rawPairs) {
      if (!p || typeof p !== 'object') continue;
      const lid = String(p.left_id || '').trim();
      const rid = String(p.right_id || '').trim();
      if (!lid || !rid || usedL.has(lid) || usedR.has(rid)) continue;
      usedL.add(lid);
      usedR.add(rid);
      cleanPairs.push({ left_id: lid, right_id: rid });
    }
    let matchedCount = 0;
    for (const p of cleanPairs) {
      if (correctSet.has(`${p.left_id}::${p.right_id}`)) matchedCount += 1;
    }
    const isCorrect = correctPairs.length > 0 && matchedCount === correctPairs.length && cleanPairs.length === correctPairs.length;
    return {
      is_correct: isCorrect,
      grading_status: 'GRADED',
      earned_points: isCorrect ? maxPoints : 0,
      max_points: maxPoints,
      feedback: isCorrect
        ? question.correct_feedback || `Chính xác tất cả ${correctPairs.length} cặp ghép đôi!`
        : question.wrong_feedback || `Đúng ${matchedCount}/${correctPairs.length} cặp ghép đôi.`,
      normalized_response: { pairs: cleanPairs, matched_count: matchedCount, total_pairs: correctPairs.length },
    };
  }

  if (qType === 'QUESTION_GROUP') {
    const children = Array.isArray(question.child_questions) ? question.child_questions : [];
    const childResponses = rawResponse.children && typeof rawResponse.children === 'object' ? rawResponse.children : {};
    let totalMax = 0;
    let autoEarned = 0;
    let pendingCount = 0;
    let correctCount = 0;
    const childGrades = {};
    for (const cq of children) {
      const cResp = childResponses[cq.id] || {};
      const res = gradeQuestionResponse(cq, cResp);
      totalMax += Number(res.max_points || 0);
      if (res.grading_status === 'PENDING_REVIEW') {
        pendingCount += 1;
      } else {
        autoEarned += Number(res.earned_points || 0);
        if (res.is_correct) correctCount += 1;
      }
      childGrades[cq.id] = res;
    }
    const scaleFactor = totalMax > 0 && maxPoints > 0 && Math.abs(totalMax - maxPoints) > 0.01 ? maxPoints / totalMax : 1;
    const scaledEarned = Math.round(autoEarned * scaleFactor * 100) / 100;
    const allAutoCorrect = pendingCount === 0 && children.length > 0 && correctCount === children.length;
    return {
      is_correct: allAutoCorrect,
      grading_status: pendingCount > 0 ? 'PENDING_REVIEW' : 'GRADED',
      earned_points: scaledEarned,
      max_points: maxPoints,
      feedback:
        pendingCount > 0
          ? `Đã chấm tự động ${children.length - pendingCount}/${children.length} câu; ${pendingCount} câu tự luận chờ giảng viên chấm.`
          : allAutoCorrect
            ? question.correct_feedback || `Chính xác toàn bộ ${children.length} câu hỏi trong chùm!`
            : question.wrong_feedback || `Đúng ${correctCount}/${children.length} câu hỏi trong chùm.`,
      normalized_response: { children: childResponses, child_grades: childGrades },
    };
  }

  if (qType === 'SHORT_ANSWER') {
    const textAns = String(rawResponse.text ?? '').trim();
    if (!textAns) {
      return {
        is_correct: false,
        grading_status: 'GRADED',
        earned_points: 0,
        max_points: maxPoints,
        feedback: 'Vui lòng nhập câu trả lời tự luận.',
        normalized_response: { text: '' },
      };
    }
    const accepted = (key.accepted_texts || []).map((t) => normText(t, false));
    const keywords = (key.keywords || []).map((k) => normText(k, false)).filter(Boolean);
    if (!key.manual_review && (accepted.length > 0 || keywords.length > 0)) {
      const lowered = normText(textAns, false);
      const exactOk = accepted.length > 0 && accepted.includes(lowered);
      const kwOk = keywords.length > 0 && keywords.every((kw) => lowered.includes(kw));
      const isCorrect = exactOk || kwOk;
      return {
        is_correct: isCorrect,
        grading_status: 'GRADED',
        earned_points: isCorrect ? maxPoints : 0,
        max_points: maxPoints,
        feedback: isCorrect
          ? question.correct_feedback || 'Câu trả lời có đầy đủ ý chính!'
          : question.wrong_feedback || 'Câu trả lời chưa đủ các ý trọng tâm.',
        normalized_response: { text: textAns },
      };
    }
    return {
      is_correct: false,
      grading_status: 'PENDING_REVIEW',
      earned_points: 0,
      max_points: maxPoints,
      feedback:
        question.correct_feedback ||
        'Đã ghi nhận câu trả lời tự luận của bạn để giảng viên xem xét.',
      normalized_response: { text: textAns },
    };
  }

  return {
    is_correct: false,
    grading_status: 'GRADED',
    earned_points: 0,
    max_points: maxPoints,
    feedback: 'Dạng câu hỏi không xác định.',
    normalized_response: {},
  };
}

/** Ký HMAC URL phát media câu hỏi (?st=...) tương thích với cơ chế bảo mật chung của LMSPLUS. */
export function signQuestionMediaUrl(secret, mediaId, userId, expiresInSec = 14400) {
  if (!secret || !mediaId || !userId) {
    return `/api/v1/teaching/banks/question-media/${encodeURIComponent(mediaId)}`;
  }
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const payload = Buffer.from(JSON.stringify({ rid: `qm_${mediaId}`, uid: userId, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`media.${payload}`).digest('base64url');
  return `/api/v1/teaching/banks/question-media/${encodeURIComponent(mediaId)}?st=${encodeURIComponent(`${payload}.${sig}`)}`;
}

export function hydrateMediaRef(rawUrl, secret, userId) {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  const m = rawUrl.match(/^\/api\/v1\/teaching\/banks\/question-media\/([A-Za-z0-9_-]+)(?:\?.*)?$/);
  if (!m) return rawUrl;
  return secret && userId ? signQuestionMediaUrl(secret, decodeURIComponent(m[1]), userId) : `/api/v1/teaching/banks/question-media/${m[1]}`;
}

export function hydrateQuestionMedia(question, secret, userId) {
  if (!question || typeof question !== 'object') return question;
  const out = { ...question };
  if (out.media_url) out.media_url = hydrateMediaRef(out.media_url, secret, userId);
  if (Array.isArray(out.media_items)) {
    out.media_items = out.media_items.map((m) =>
      m && typeof m === 'object' ? { ...m, url: hydrateMediaRef(m.url, secret, userId) } : m
    );
  }
  if (Array.isArray(out.options)) {
    out.options = out.options.map((o) =>
      o && typeof o === 'object' && o.media_url ? { ...o, media_url: hydrateMediaRef(o.media_url, secret, userId) } : o
    );
  }
  if (out.answer_key && typeof out.answer_key === 'object') {
    const ak = { ...out.answer_key };
    if (Array.isArray(ak.left_items)) {
      ak.left_items = ak.left_items.map((x) =>
        x && typeof x === 'object' && x.media_url ? { ...x, media_url: hydrateMediaRef(x.media_url, secret, userId) } : x
      );
    }
    if (Array.isArray(ak.right_items)) {
      ak.right_items = ak.right_items.map((x) =>
        x && typeof x === 'object' && x.media_url ? { ...x, media_url: hydrateMediaRef(x.media_url, secret, userId) } : x
      );
    }
    out.answer_key = ak;
  }
  if (out.matching_data && typeof out.matching_data === 'object') {
    out.matching_data = {
      ...out.matching_data,
      left_items: Array.isArray(out.matching_data.left_items)
        ? out.matching_data.left_items.map((x) =>
            x && typeof x === 'object' && x.media_url ? { ...x, media_url: hydrateMediaRef(x.media_url, secret, userId) } : x
          )
        : [],
      right_items: Array.isArray(out.matching_data.right_items)
        ? out.matching_data.right_items.map((x) =>
            x && typeof x === 'object' && x.media_url ? { ...x, media_url: hydrateMediaRef(x.media_url, secret, userId) } : x
          )
        : [],
    };
  }
  if (Array.isArray(out.child_questions)) {
    out.child_questions = out.child_questions.map((cq) => hydrateQuestionMedia(cq, secret, userId));
  }
  return out;
}
