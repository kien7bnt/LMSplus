/**
 * LMSPLUS — Bộ component làm bài tương tác dùng chung cho Học viên
 * (áp dụng cả Đề kiểm tra theo lớp, Bài tập đánh giá và Quiz trong Bài giảng):
 *  - Hỗ trợ đủ 8 dạng: Trắc nghiệm đơn, Nhiều lựa chọn, Đúng/Sai, Sắp xếp từ/câu,
 *    Câu hỏi chùm, Tự luận, Ghép đôi (SVG Connect Board) và Điền khuyết (1 hoặc nhiều ô).
 */
import React from 'react';
import type {
  FillBlankItemSpec,
  MatchingItemSpec,
  MatchingPairSpec,
  QuestionMediaType,
  QuestionSpec,
  QuestionType,
} from '../apiTypes';
import { IconRotateCcw } from './Icons';
import { LatexInputControl, MathText } from './LatexSupport';
import { MatchingConnectBoard } from './MatchingConnectBoard';
import { QuestionMediaPreview } from './QuestionMediaControl';
import { Tone } from '../ui';

export interface StudentRenderQuestion {
  id: string;
  question_type: QuestionType;
  prompt: string;
  points: number;
  options: Array<{
    id: string;
    text: string;
    media_url?: string | null;
    media_type?: QuestionMediaType;
    is_correct?: boolean;
  }>;
  media_url?: string | null;
  media_type?: QuestionMediaType;
  media_items?: Array<{ url: string; media_type?: QuestionMediaType; caption?: string }>;
  blank_count?: number;
  ordering_items?: string[];
  matching_data?: {
    left_items: MatchingItemSpec[];
    right_items: MatchingItemSpec[];
  };
  group_title?: string;
  child_questions?: StudentRenderQuestion[];
}

export function isStudentResponseFilled(
  resp: Record<string, unknown> | undefined,
  q?: Partial<StudentRenderQuestion>
): boolean {
  if (!resp) return false;
  if (q?.question_type === 'QUESTION_GROUP' && Array.isArray(q.child_questions) && q.child_questions.length > 0) {
    const childMap = (resp.children && typeof resp.children === 'object' ? resp.children : {}) as Record<
      string,
      Record<string, unknown>
    >;
    return q.child_questions.every((cq) => isStudentResponseFilled(childMap[cq.id], cq));
  }
  if (typeof resp.selected_option_id === 'string' && resp.selected_option_id.trim() !== '') return true;
  if (typeof resp.option_id === 'string' && resp.option_id.trim() !== '') return true;
  if (Array.isArray(resp.selected_option_ids) && resp.selected_option_ids.length > 0) return true;
  if (typeof resp.boolean_answer === 'boolean' || typeof resp.value === 'boolean') return true;
  if (Array.isArray(resp.ordered_items) && resp.ordered_items.length > 0) return true;
  if (Array.isArray(resp.pairs) && resp.pairs.length > 0) return true;
  if (Array.isArray(resp.blank_answers) && resp.blank_answers.some((b) => String(b ?? '').trim() !== '')) return true;
  if (typeof resp.text === 'string' && resp.text.trim() !== '') return true;
  return false;
}

export type StudentReadableCorrectAnswer = {
  correct_option_ids?: string[];
  accepted_texts?: string[];
  blanks?: FillBlankItemSpec[];
  sample_answer?: string;
  keywords?: string[];
  correct_sentence?: string;
  correct_pairs?: MatchingPairSpec[];
  children?: Record<string, StudentReadableCorrectAnswer>;
};

export function formatReadableStudentResponse(
  questionType: QuestionType,
  resp: Record<string, unknown> | null | undefined,
  options: Array<{ id: string; text: string }> = [],
  q?: Partial<StudentRenderQuestion>
): string {
  const safe = resp || {};
  if (questionType === 'ORDERING') {
    if (Array.isArray(safe.ordered_items) && safe.ordered_items.length > 0) {
      return (safe.ordered_items as string[]).join(' ');
    }
    if (typeof safe.text === 'string' && safe.text.trim()) return safe.text.trim();
    return 'Chưa sắp xếp';
  }
  if (questionType === 'MATCHING') {
    const pairs = Array.isArray(safe.pairs) ? (safe.pairs as MatchingPairSpec[]) : [];
    if (pairs.length === 0) return 'Chưa nối cặp nào';
    const lefts = q?.matching_data?.left_items || [];
    const rights = q?.matching_data?.right_items || [];
    return pairs
      .map((p) => {
        const l = lefts.find((x) => x.id === p.left_id);
        const r = rights.find((x) => x.id === p.right_id);
        return `${l?.text || p.left_id} → ${r?.text || p.right_id}`;
      })
      .join(' | ');
  }
  if (questionType === 'FILL_BLANK' && Array.isArray(safe.blank_answers) && safe.blank_answers.length > 0) {
    return (safe.blank_answers as string[]).map((v, i) => `Ô #${i + 1}: ${v || '—'}`).join(' · ');
  }
  if (questionType === 'QUESTION_GROUP') {
    const childMap = (safe.children && typeof safe.children === 'object' ? safe.children : {}) as Record<
      string,
      Record<string, unknown>
    >;
    const count = q?.child_questions
      ? q.child_questions.filter((cq) => isStudentResponseFilled(childMap[cq.id], cq)).length
      : Object.keys(childMap).length;
    return q?.child_questions
      ? `Đã làm ${count}/${q.child_questions.length} câu hỏi con`
      : `${count} câu trả lời con`;
  }
  if (typeof safe.text === 'string' && safe.text.trim()) return safe.text.trim();
  if (Array.isArray(safe.selected_option_ids) && safe.selected_option_ids.length > 0) {
    return (safe.selected_option_ids as string[])
      .map((id) => options.find((o) => o.id === id)?.text || id)
      .join(', ');
  }
  const singleId =
    typeof safe.selected_option_id === 'string'
      ? safe.selected_option_id
      : typeof safe.option_id === 'string'
        ? safe.option_id
        : '';
  if (singleId) {
    if (questionType === 'TRUE_FALSE') return singleId === 'true' ? 'Đúng' : singleId === 'false' ? 'Sai' : singleId;
    return options.find((o) => o.id === singleId)?.text || singleId;
  }
  if (typeof safe.boolean_answer === 'boolean') return safe.boolean_answer ? 'Đúng' : 'Sai';
  if (typeof safe.value === 'boolean') return safe.value ? 'Đúng' : 'Sai';
  return 'Chưa trả lời';
}

export function formatReadableStudentCorrectAnswer(
  questionType: QuestionType,
  ca: StudentReadableCorrectAnswer | undefined,
  options: Array<{ id: string; text: string }> = [],
  q?: Partial<StudentRenderQuestion>
): string {
  if (!ca) return '';
  if (questionType === 'ORDERING' && ca.correct_sentence) return ca.correct_sentence;
  if (questionType === 'MATCHING' && Array.isArray(ca.correct_pairs) && ca.correct_pairs.length > 0) {
    const lefts = q?.matching_data?.left_items || [];
    const rights = q?.matching_data?.right_items || [];
    return ca.correct_pairs
      .map((p) => {
        const l = lefts.find((x) => x.id === p.left_id);
        const r = rights.find((x) => x.id === p.right_id);
        return `${l?.text || p.left_id} → ${r?.text || p.right_id}`;
      })
      .join(' | ');
  }
  if (Array.isArray(ca.blanks) && ca.blanks.length > 1) {
    return ca.blanks.map((b) => `Ô #${b.index}: ${(b.acceptable_answers || []).join(' | ')}`).join(' · ');
  }
  if (Array.isArray(ca.correct_option_ids) && ca.correct_option_ids.length > 0) {
    return ca.correct_option_ids
      .map((id) => {
        if (questionType === 'TRUE_FALSE') return id === 'true' ? 'Đúng' : 'Sai';
        return options.find((o) => o.id === id)?.text || id;
      })
      .join(', ');
  }
  if (Array.isArray(ca.accepted_texts) && ca.accepted_texts.length > 0) return ca.accepted_texts.join(' / ');
  if (ca.sample_answer) return ca.sample_answer;
  return '';
}

function collectQuestionMediaItems(q: Pick<StudentRenderQuestion, 'media_url' | 'media_type' | 'media_items'>) {
  const items: Array<{ url: string; media_type?: QuestionMediaType; caption?: string }> = [];
  const seen = new Set<string>();
  if (Array.isArray(q.media_items)) {
    for (const m of q.media_items) {
      const url = typeof m?.url === 'string' ? m.url.trim() : '';
      if (!url || seen.has(url)) continue;
      seen.add(url);
      items.push({ url, media_type: m.media_type, caption: m.caption });
    }
  }
  const primary = typeof q.media_url === 'string' ? q.media_url.trim() : '';
  if (primary && !seen.has(primary)) {
    items.unshift({ url: primary, media_type: q.media_type });
  }
  return items;
}

export function StudentQuestionMediaList({
  q,
  compact = false,
  style,
}: {
  q: Pick<StudentRenderQuestion, 'media_url' | 'media_type' | 'media_items'>;
  compact?: boolean;
  style?: React.CSSProperties;
}) {
  const items = collectQuestionMediaItems(q);
  if (items.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 8 : 12, ...style }}>
      {items.map((item, idx) => (
        <div key={`${item.url}-${idx}`}>
          <QuestionMediaPreview url={item.url} mediaType={item.media_type} compact={compact} />
          {item.caption && (
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>{item.caption}</div>
          )}
        </div>
      ))}
    </div>
  );
}

export const StudentQuestionInputItem: React.FC<{
  q: StudentRenderQuestion;
  value: Record<string, unknown>;
  namePrefix: string;
  labelPrefix?: string;
  disabled?: boolean;
  onChange: (next: Record<string, unknown>) => void;
}> = ({ q, value, namePrefix, labelPrefix = 'Câu', disabled = false, onChange }) => {
  const ans = value || {};
  const qType = q.question_type || 'SINGLE_CHOICE';

  if (qType === 'QUESTION_GROUP') {
    const childAnswers =
      ans.children && typeof ans.children === 'object'
        ? (ans.children as Record<string, Record<string, unknown>>)
        : {};
    const children = Array.isArray(q.child_questions) ? q.child_questions : [];

    return (
      <div className="qd-preview-stack">
        <div className="qd-preview-card qd-preview-card--context">
          <div className="qd-preview-card__meta">
            <Tone tone="warning">Ngữ cảnh dùng chung</Tone>
            <span className="t-small t-muted tabular-nums">
              {children.length} câu hỏi con · Tổng {q.points} điểm
            </span>
          </div>
          {q.group_title && <h4 className="qd-preview-card__title">{q.group_title}</h4>}
          <div className="m-measure qd-preview-card__stem">
            <MathText text={q.prompt} />
          </div>
          <StudentQuestionMediaList q={q} />
        </div>

        <div className="qd-preview-children">
          {children.map((cq, cIdx) => {
            const cKey = cq.id || `c_${cIdx + 1}`;
            return (
              <div key={cKey} className="ls-block-surface">
                <div style={{ marginBottom: 8 }}>
                  <strong>{labelPrefix} ({cIdx + 1})</strong>{' '}
                  <span className="t-muted t-small tabular-nums">({cq.points} điểm)</span>
                </div>
                <StudentQuestionInputItem
                  q={cq}
                  value={childAnswers[cKey] || {}}
                  namePrefix={`${namePrefix}_c_${cKey}`}
                  labelPrefix={`Ý ${cIdx + 1}`}
                  disabled={disabled}
                  onChange={(nextChild) =>
                    onChange({
                      ...ans,
                      children: { ...childAnswers, [cKey]: nextChild },
                    })
                  }
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const selectedIds = Array.isArray(ans.selected_option_ids)
    ? (ans.selected_option_ids as string[])
    : typeof ans.selected_option_id === 'string'
      ? [ans.selected_option_id]
      : typeof ans.option_id === 'string'
        ? [ans.option_id]
        : [];
  const pickedSingleId =
    typeof ans.selected_option_id === 'string'
      ? ans.selected_option_id
      : typeof ans.option_id === 'string'
        ? ans.option_id
        : '';

  const orderingPool: string[] = Array.isArray(q.ordering_items) && q.ordering_items.length > 0
    ? q.ordering_items
    : String(q.prompt || '')
        .split(/\s*\/\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
  const chosenOrdered: string[] = Array.isArray(ans.ordered_items)
    ? (ans.ordered_items as string[])
    : [];

  const blankCount = Math.max(1, Number(q.blank_count || 1));
  const blankValues: string[] = Array.isArray(ans.blank_answers)
    ? (ans.blank_answers as string[])
    : typeof ans.text === 'string' && ans.text
      ? [ans.text]
      : [];

  return (
    <div>
      {qType !== 'ORDERING' ? (
        <div className="m-measure" style={{ marginBottom: 8 }}>
          <MathText text={q.prompt} />
        </div>
      ) : (
        <div className="m-measure" style={{ marginBottom: 8 }}>
          Sắp xếp các từ / cụm từ sau thành câu hoàn chỉnh:
        </div>
      )}
      <StudentQuestionMediaList q={q} />

      {qType === 'SINGLE_CHOICE' && (
        <div className="t-list" style={{ marginTop: 8 }}>
          {q.options.map((opt) => (
            <label key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 34, cursor: disabled ? 'default' : 'pointer' }}>
              <input
                type="radio"
                disabled={disabled}
                name={`${namePrefix}_q_${q.id}`}
                checked={pickedSingleId === opt.id}
                onChange={() => onChange({ selected_option_id: opt.id })}
              />
              <span>
                <MathText text={opt.text} />
                {opt.media_url && <QuestionMediaPreview url={opt.media_url} mediaType={opt.media_type} compact />}
              </span>
            </label>
          ))}
        </div>
      )}

      {qType === 'MULTIPLE_CHOICE' && (
        <div className="t-list" style={{ marginTop: 8 }}>
          {q.options.map((opt) => {
            const checked = selectedIds.includes(opt.id);
            return (
              <label key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 34, cursor: disabled ? 'default' : 'pointer' }}>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={checked}
                  onChange={() => {
                    const next = checked ? selectedIds.filter((id) => id !== opt.id) : [...selectedIds, opt.id];
                    onChange({ selected_option_ids: next });
                  }}
                />
                <span>
                  <MathText text={opt.text} />
                  {opt.media_url && <QuestionMediaPreview url={opt.media_url} mediaType={opt.media_type} compact />}
                </span>
              </label>
            );
          })}
        </div>
      )}

      {qType === 'TRUE_FALSE' && (
        <div className="t-actions" style={{ marginTop: 8 }}>
          {(q.options && q.options.length >= 2
            ? q.options.slice(0, 2)
            : [
                { id: 'true', text: 'Đúng' },
                { id: 'false', text: 'Sai' },
              ]
          ).map((opt, oi) => {
            const isTrue = opt.id === 'true' || oi === 0;
            const checked = isTrue
              ? ans.boolean_answer === true || ans.selected_option_id === 'true'
              : ans.boolean_answer === false || ans.selected_option_id === 'false';
            return (
              <label key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 34, cursor: disabled ? 'default' : 'pointer' }}>
                <input
                  type="radio"
                  disabled={disabled}
                  name={`${namePrefix}_tf_${q.id}`}
                  checked={checked}
                  onChange={() =>
                    onChange({
                      boolean_answer: isTrue,
                      selected_option_id: isTrue ? 'true' : 'false',
                      value: isTrue,
                    })
                  }
                />
                <MathText text={opt.text || (isTrue ? 'Đúng' : 'Sai')} />
              </label>
            );
          })}
        </div>
      )}

      {qType === 'ORDERING' && (
        <div className="qd-preview-ordering" style={{ marginTop: 8 }}>
          <div className="qd-ordering-answer-zone">
            <div className="qd-section-head">
              <span className="t-small t-muted">Thứ tự bạn chọn (bấm thẻ đã chọn để gỡ):</span>
              {!disabled && chosenOrdered.length > 0 && (
                <button
                  type="button"
                  className="em-qact-btn"
                  onClick={() => onChange({ ordered_items: [], text: '' })}
                >
                  <IconRotateCcw size={12} /> Làm lại
                </button>
              )}
            </div>
            <div className="qd-chip-row">
              {chosenOrdered.length === 0 ? (
                <span className="t-small t-muted">Chưa chọn thẻ nào…</span>
              ) : (
                chosenOrdered.map((tok, idx) => (
                  <button
                    key={`${tok}-${idx}`}
                    type="button"
                    disabled={disabled}
                    className="qd-order-chip is-chosen"
                    onClick={() => {
                      const next = chosenOrdered.filter((_, i) => i !== idx);
                      onChange({ ordered_items: next, text: next.join(' ') });
                    }}
                  >
                    {tok}
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="qd-chip-row">
            {orderingPool.map((tok, idx) => {
              const poolCount = orderingPool.filter((x) => x === tok).length;
              const usedCount = chosenOrdered.filter((x) => x === tok).length;
              const exhausted = usedCount >= poolCount;
              return (
                <button
                  key={`${tok}-${idx}`}
                  type="button"
                  disabled={disabled || exhausted}
                  className="qd-order-chip"
                  style={exhausted ? { opacity: 0.45, cursor: 'default' } : undefined}
                  onClick={() => {
                    const next = [...chosenOrdered, tok];
                    onChange({ ordered_items: next, text: next.join(' ') });
                  }}
                >
                  {tok}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {qType === 'MATCHING' && q.matching_data && (
        <div style={{ marginTop: 8 }}>
          <MatchingConnectBoard
            leftItems={q.matching_data.left_items || []}
            rightItems={q.matching_data.right_items || []}
            pairs={Array.isArray(ans.pairs) ? (ans.pairs as MatchingPairSpec[]) : []}
            readonly={disabled}
            leftTitle="Cột A"
            rightTitle="Cột B"
            showSummary
            onChange={(nextPairs) => onChange({ pairs: nextPairs })}
          />
        </div>
      )}

      {qType === 'FILL_BLANK' && blankCount > 1 && (
        <div className="qd-preview-blanks" style={{ marginTop: 8 }}>
          {Array.from({ length: blankCount }, (_, i) => (
            <div key={i} className="qd-preview-blank-row">
              <span className="qd-blank-badge tabular-nums">Ô #{i + 1}</span>
              <input
                type="text"
                disabled={disabled}
                className="t-input t-input--sm"
                value={blankValues[i] || ''}
                placeholder={`Điền từ ô #${i + 1}…`}
                onChange={(e) => {
                  const next = Array.from({ length: blankCount }, (_, k) => blankValues[k] || '');
                  next[i] = e.target.value;
                  onChange({ blank_answers: next, text: next[0] || '' });
                }}
              />
            </div>
          ))}
        </div>
      )}

      {qType === 'FILL_BLANK' && blankCount <= 1 && (
        <div style={{ marginTop: 8 }}>
          <LatexInputControl
            as="textarea"
            rows={2}
            allowBareLatex
            disabled={disabled}
            value={typeof ans.text === 'string' ? ans.text : blankValues[0] || ''}
            onChange={(next) => onChange({ text: next, blank_answers: [next] })}
            placeholder="Nhập đáp án ngắn gọn (có thể dùng nút Chèn công thức LaTeX)…"
            ariaLabel={`${labelPrefix} ${q.id}`}
            toggleLabel="Chèn công thức LaTeX"
          />
        </div>
      )}

      {qType === 'SHORT_ANSWER' && (
        <div style={{ marginTop: 8 }}>
          <LatexInputControl
            as="textarea"
            rows={4}
            disabled={disabled}
            value={typeof ans.text === 'string' ? ans.text : ''}
            onChange={(next) => onChange({ text: next })}
            placeholder="Nhập câu trả lời tự luận của bạn (có thể chèn công thức LaTeX)…"
            ariaLabel={`${labelPrefix} ${q.id}`}
            toggleLabel="Chèn công thức LaTeX"
          />
        </div>
      )}
    </div>
  );
};

export function toStudentRenderQuestion(q: QuestionSpec & { id?: string }): StudentRenderQuestion {
  return {
    id: q.id || '',
    question_type: q.question_type,
    prompt: q.prompt,
    points: Number(q.points ?? 1),
    options: (q.options || []).map((o) => ({
      id: o.id,
      text: o.text,
      media_url: o.media_url,
      media_type: o.media_type,
      is_correct: o.is_correct,
    })),
    media_url: q.media_url,
    media_type: q.media_type,
    media_items: q.media_items,
    blank_count: q.blank_count ?? q.answer_key?.blanks?.length,
    ordering_items: q.ordering_items ?? q.answer_key?.ordering_items,
    matching_data: q.matching_data ?? (
      q.answer_key?.left_items && q.answer_key?.right_items
        ? { left_items: q.answer_key.left_items, right_items: q.answer_key.right_items }
        : undefined
    ),
    group_title: q.group_title ?? q.answer_key?.group_title,
    child_questions: Array.isArray(q.child_questions) ? q.child_questions.map(toStudentRenderQuestion) : undefined,
  };
}
