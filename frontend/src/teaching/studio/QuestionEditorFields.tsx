import React, { useEffect, useRef, useState } from 'react';
import {
  QuestionBankItem,
  QuestionDifficulty,
  QuestionOptionSpec,
  QuestionSpec,
  QuestionType,
  teachingApi,
} from '../api';
import {
  LatexInputControl,
  LatexOptionTarget,
  LatexOptionsAssistant,
  MathText,
} from '../components/LatexSupport';
import { Btn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  SearchInput,
  Tone,
  errMsg,
  useAsync,
  useDebounced,
  useToast, UiSelect } from '../ui';
import { IconPlus } from '../components/Icons';
import { QuestionMediaControl, QuestionMediaGallery } from '../components/QuestionMediaControl';
import {
  SingleQuestionEditorBody,
  createEmptyQuestionDraft,
  draftFromQuestionSpec,
  serializeQuestionDraft,
} from '../components/QuestionSubEditors';

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  SINGLE_CHOICE: 'Trắc nghiệm 1 đáp án',
  MULTIPLE_CHOICE: 'Nhiều lựa chọn',
  TRUE_FALSE: 'Đúng / Sai',
  FILL_BLANK: 'Điền khuyết',
  SHORT_ANSWER: 'Tự luận',
  ORDERING: 'Sắp xếp từ / câu',
  MATCHING: 'Ghép đôi',
  QUESTION_GROUP: 'Câu hỏi chùm',
};

const INLINE_FORM_QUESTION_TYPES: QuestionType[] = [
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'FILL_BLANK',
  'SHORT_ANSWER',
  'ORDERING',
  'MATCHING',
];

export const DIFFICULTY_LABELS: Record<QuestionDifficulty, string> = {
  EASY: 'Dễ',
  MEDIUM: 'Trung bình',
  HARD: 'Khó',
  VERY_HARD: 'Rất khó',
};

export function createDefaultQuestionSpec(questionType: QuestionType = 'SINGLE_CHOICE'): QuestionSpec {
  const uid = () => `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  if (questionType === 'TRUE_FALSE') {
    return {
      id: uid(),
      question_type: 'TRUE_FALSE',
      prompt: 'Nhận định sau đây là Đúng hay Sai?',
      options: [
        { id: 'true', text: 'Đúng', is_correct: true },
        { id: 'false', text: 'Sai', is_correct: false },
      ],
      answer_key: { correct_option_ids: ['true'], boolean_answer: true },
      points: 1,
      explanation: '',
    };
  }
  if (questionType === 'MULTIPLE_CHOICE') {
    return {
      id: uid(),
      question_type: 'MULTIPLE_CHOICE',
      prompt: 'Chọn tất cả các phương án đúng:',
      options: [
        { id: 'opt_a', text: 'Phương án A', is_correct: true },
        { id: 'opt_b', text: 'Phương án B', is_correct: true },
        { id: 'opt_c', text: 'Phương án C', is_correct: false },
      ],
      answer_key: { correct_option_ids: ['opt_a', 'opt_b'] },
      points: 1,
      explanation: '',
    };
  }
  if (questionType === 'FILL_BLANK') {
    return {
      id: uid(),
      question_type: 'FILL_BLANK',
      prompt: 'Điền kết quả thích hợp vào chỗ trống:',
      options: [],
      answer_key: { accepted_texts: [''], case_sensitive: false },
      points: 1,
      explanation: '',
    };
  }
  if (questionType === 'SHORT_ANSWER') {
    return {
      id: uid(),
      question_type: 'SHORT_ANSWER',
      prompt: 'Giải thích ngắn gọn cách làm của em:',
      options: [],
      answer_key: { keywords: [], sample_answer: '' },
      points: 1,
      explanation: '',
    };
  }
  if (questionType === 'ORDERING' || questionType === 'MATCHING') {
    return {
      ...(serializeQuestionDraft(createEmptyQuestionDraft(questionType)) as unknown as QuestionSpec),
      id: uid(),
    };
  }
  return {
    id: uid(),
    question_type: 'SINGLE_CHOICE',
    prompt: 'Nhập nội dung câu hỏi…',
    options: [
      { id: 'opt_a', text: 'Phương án A', is_correct: true },
      { id: 'opt_b', text: 'Phương án B', is_correct: false },
      { id: 'opt_c', text: 'Phương án C', is_correct: false },
    ],
    answer_key: { correct_option_ids: ['opt_a'] },
    points: 1,
    explanation: '',
  };
}

export const QuestionForm: React.FC<{
  value: QuestionSpec;
  onChange: (next: QuestionSpec) => void;
  disabled?: boolean;
  courseId?: string | null;
}> = ({ value, onChange, disabled, courseId }) => {
  const qType = value.question_type || 'SINGLE_CHOICE';
  const options = value.options || [];
  const answerKey = value.answer_key || {};
  const [activeOptIdx, setActiveOptIdx] = useState(0);
  const [rawAcceptedTexts, setRawAcceptedTexts] = useState(() => (answerKey.accepted_texts || []).join('\n'));
  const optionRefs = useRef<Array<HTMLInputElement | null>>([]);
  const joinedAccepted = (answerKey.accepted_texts || []).join('\n');

  useEffect(() => {
    setRawAcceptedTexts((prev) => {
      const prevNorm = prev
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .join('\n');
      return prevNorm === joinedAccepted ? prev : joinedAccepted;
    });
  }, [value.id, joinedAccepted]);
  const safeOptIdx = options.length > 0 ? Math.min(activeOptIdx, options.length - 1) : 0;
  const activeOption = options[safeOptIdx];
  const activeOptionTarget: LatexOptionTarget | null = activeOption
    ? {
        label: `Phương án ${safeOptIdx + 1}`,
        value: activeOption.text || '',
        inputEl: optionRefs.current[safeOptIdx] || null,
        onChange: (nextText) =>
          syncChoiceOptions(
            options.map((o) => (o.id === activeOption.id ? { ...o, text: nextText } : o)),
            qType === 'SINGLE_CHOICE'
          ),
      }
    : null;

  const handleTypeChange = (nextType: QuestionType) => {
    if (nextType === qType) return;
    const base = createDefaultQuestionSpec(nextType);
    onChange({
      ...base,
      id: value.id || base.id,
      prompt: value.prompt || base.prompt,
      points: value.points ?? 1,
      explanation: value.explanation || '',
      correct_feedback: value.correct_feedback || '',
      wrong_feedback: value.wrong_feedback || '',
      media_url: value.media_url ?? null,
      media_type: value.media_type,
      media_items: value.media_items || [],
    });
  };

  const syncChoiceOptions = (nextOptions: QuestionOptionSpec[], singleMode: boolean) => {
    let ensured = nextOptions;
    if (singleMode && ensured.filter((o) => o.is_correct).length === 0 && ensured.length > 0) {
      ensured = ensured.map((o, idx) => ({ ...o, is_correct: idx === 0 }));
    }
    const correctIds = ensured.filter((o) => o.is_correct).map((o) => o.id);
    onChange({
      ...value,
      options: ensured,
      answer_key: {
        ...answerKey,
        correct_option_ids: correctIds,
      },
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="t-form-grid">
        <Field label="Loại câu hỏi">
          <UiSelect
            className="t-input"
            value={qType}
            disabled={disabled}
            onChange={(e) => handleTypeChange(e.target.value as QuestionType)}
          >
            {(qType === 'QUESTION_GROUP'
              ? [...INLINE_FORM_QUESTION_TYPES, 'QUESTION_GROUP' as QuestionType]
              : INLINE_FORM_QUESTION_TYPES
            ).map((t) => (
              <option key={t} value={t}>
                {QUESTION_TYPE_LABELS[t]}
              </option>
            ))}
          </UiSelect>
        </Field>
        <Field label="Điểm số câu hỏi">
          <input
            type="number"
            min={0.5}
            max={100}
            step={0.5}
            className="t-input tabular-nums"
            value={value.points ?? 1}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, points: Math.max(0.5, Number(e.target.value) || 1) })}
          />
        </Field>
      </div>

      {(qType === 'ORDERING' || qType === 'MATCHING') ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <SingleQuestionEditorBody
            courseId={courseId || undefined}
            draft={draftFromQuestionSpec(value)}
            hideMediaControl={disabled}
            onChange={(nextDraft) => {
              const serialized = serializeQuestionDraft(nextDraft) as unknown as Partial<QuestionSpec>;
              onChange({ ...value, ...serialized, points: value.points ?? serialized.points ?? 1 });
            }}
          />
          {disabled && (
            <QuestionMediaGallery
              items={value.media_items}
              url={value.media_url}
              mediaType={value.media_type}
            />
          )}
        </div>
      ) : qType === 'QUESTION_GROUP' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Tone tone="info">
            Câu hỏi chùm ({(value.child_questions || []).length} câu hỏi con). Có thể xem và chỉnh sửa trực tiếp ngữ cảnh, media dùng chung hoặc từng câu con.
          </Tone>
          <Field label="Tiêu đề nhóm / Phần (tuỳ chọn)">
            <input
              className="t-input"
              disabled={disabled}
              value={value.group_title || ''}
              onChange={(e) => onChange({ ...value, group_title: e.target.value })}
              placeholder="Ví dụ: Đoạn hội thoại Part 3 / Đoạn văn đọc hiểu…"
            />
          </Field>
          <Field label="Ngữ cảnh / Đoạn văn dùng chung">
            <LatexInputControl
              as="textarea"
              rows={3}
              value={value.prompt || ''}
              disabled={disabled}
              onChange={(next) => onChange({ ...value, prompt: next })}
              placeholder="Nhập ngữ cảnh dùng chung cho cả chùm câu hỏi…"
              ariaLabel="Ngữ cảnh dùng chung"
            />
          </Field>
          <QuestionMediaControl
            courseId={courseId}
            label="Media dùng chung cho chùm (Ảnh / Audio / Video)"
            url={value.media_url}
            mediaType={value.media_type}
            items={value.media_items}
            multiple
            disabled={disabled}
            onChange={(url, mediaType) =>
              onChange({
                ...value,
                media_url: url,
                media_type: url ? mediaType : undefined,
                media_items: url
                  ? [{ url, media_type: mediaType === 'audio' || mediaType === 'video' ? mediaType : 'image' }]
                  : [],
              })
            }
            onItemsChange={(mediaItems) =>
              onChange({
                ...value,
                media_items: mediaItems,
                media_url: mediaItems[0]?.url || null,
                media_type: mediaItems[0]?.media_type || undefined,
              })
            }
          />
          {(value.child_questions || []).map((cq, ci) => (
            <div
              key={cq.id || ci}
              style={{
                padding: 12,
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <strong style={{ fontSize: 13, color: 'var(--text-primary)' }}>Câu con #{ci + 1}</strong>
              <QuestionForm
                value={cq}
                courseId={courseId}
                disabled={disabled}
                onChange={(nextChild) =>
                  onChange({
                    ...value,
                    child_questions: (value.child_questions || []).map((oldChild, idx) =>
                      idx === ci ? nextChild : oldChild
                    ),
                  })
                }
              />
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="Nội dung câu hỏi" required>
            <LatexInputControl
              as="textarea"
              rows={2}
              value={value.prompt || ''}
              disabled={disabled}
              onChange={(next) => onChange({ ...value, prompt: next })}
              placeholder="Nhập câu hỏi rõ ràng, ngắn gọn cho học viên… (dùng $...$ cho công thức)"
              ariaLabel="Nội dung câu hỏi"
            />
          </Field>
          <QuestionMediaControl
            courseId={courseId}
            url={value.media_url}
            mediaType={value.media_type}
            items={value.media_items}
            multiple
            disabled={disabled}
            onChange={(url, mediaType) =>
              onChange({
                ...value,
                media_url: url,
                media_type: url ? mediaType : undefined,
                media_items: url
                  ? [{ url, media_type: mediaType === 'audio' || mediaType === 'video' ? mediaType : 'image' }]
                  : [],
              })
            }
            onItemsChange={(mediaItems) =>
              onChange({
                ...value,
                media_items: mediaItems,
                media_url: mediaItems[0]?.url || null,
                media_type: mediaItems[0]?.media_type || undefined,
              })
            }
          />
        </div>
      )}

      {(qType === 'SINGLE_CHOICE' || qType === 'MULTIPLE_CHOICE') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="t-field__label">
            Các phương án trả lời ({qType === 'SINGLE_CHOICE' ? 'chọn 1 đáp án đúng' : 'chọn 1 hoặc nhiều đáp án đúng'})
          </span>
          {options.map((opt, idx) => {
            const isCorrect =
              Boolean(opt.is_correct) || Boolean(answerKey.correct_option_ids?.includes(opt.id));
            return (
              <div key={opt.id} className="ls-option-editor-row">
                <button
                  type="button"
                  className={`t-btn t-btn--small ${isCorrect ? 't-btn--primary' : 't-btn--quiet'}`}
                  disabled={disabled}
                  aria-pressed={isCorrect}
                  onClick={() => {
                    if (qType === 'SINGLE_CHOICE') {
                      syncChoiceOptions(
                        options.map((o) => ({ ...o, is_correct: o.id === opt.id })),
                        true
                      );
                    } else {
                      syncChoiceOptions(
                        options.map((o) => (o.id === opt.id ? { ...o, is_correct: !isCorrect } : o)),
                        false
                      );
                    }
                  }}
                >
                  {isCorrect ? '✓ Đúng' : 'Đặt đúng'}
                </button>
                <input
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  className="t-input"
                  style={{ flex: '1 1 180px', minWidth: 0 }}
                  value={opt.text}
                  disabled={disabled}
                  placeholder={`Phương án ${idx + 1}…`}
                  aria-label={`Nội dung phương án ${idx + 1}`}
                  onFocus={() => setActiveOptIdx(idx)}
                  onChange={(e) =>
                    syncChoiceOptions(
                      options.map((o) => (o.id === opt.id ? { ...o, text: e.target.value } : o)),
                      qType === 'SINGLE_CHOICE'
                    )
                  }
                />
                {(opt.media_url || !disabled) && (
                  <QuestionMediaControl
                    courseId={courseId}
                    compact
                    allowedTypes={['image']}
                    url={opt.media_url}
                    mediaType={opt.media_type}
                    disabled={disabled}
                    onChange={(url, mediaType) =>
                      syncChoiceOptions(
                        options.map((o) =>
                          o.id === opt.id ? { ...o, media_url: url, media_type: url ? mediaType : undefined } : o
                        ),
                        qType === 'SINGLE_CHOICE'
                      )
                    }
                  />
                )}
                <button
                  type="button"
                  className="t-icon-btn"
                  disabled={disabled || options.length <= 2}
                  aria-label={`Xóa phương án ${idx + 1}`}
                  onClick={() =>
                    syncChoiceOptions(
                      options.filter((o) => o.id !== opt.id),
                      qType === 'SINGLE_CHOICE'
                    )
                  }
                >
                  ✕
                </button>
              </div>
            );
          })}
          <LatexOptionsAssistant
            activeTarget={activeOptionTarget}
            previewItems={options.map((o, i) => ({ label: `PA ${i + 1}`, value: o.text || '' }))}
            disabled={disabled}
          />
          {!disabled && options.length < 8 && (
            <div>
              <Btn
                small
                variant="quiet"
                onClick={() => {
                  const nextId = `opt_${Date.now().toString(36)}_${options.length + 1}`;
                  syncChoiceOptions(
                    [...options, { id: nextId, text: `Phương án ${options.length + 1}`, is_correct: false }],
                    qType === 'SINGLE_CHOICE'
                  );
                }}
               icon={<IconPlus size={14} />}>
                Thêm phương án
              </Btn>
            </div>
          )}
        </div>
      )}

      {qType === 'TRUE_FALSE' && (
        <Field label="Đáp án đúng">
          <div className="t-actions">
            {[
              { id: 'true', label: 'Đúng', boolVal: true },
              { id: 'false', label: 'Sai', boolVal: false },
            ].map((choice) => {
              const active =
                answerKey.boolean_answer === choice.boolVal ||
                answerKey.correct_option_ids?.includes(choice.id) ||
                options.find((o) => o.id === choice.id)?.is_correct;
              return (
                <Btn
                  key={choice.id}
                  variant={active ? 'primary' : 'quiet'}
                  disabled={disabled}
                  onClick={() =>
                    onChange({
                      ...value,
                      options: [
                        { id: 'true', text: 'Đúng', is_correct: choice.boolVal },
                        { id: 'false', text: 'Sai', is_correct: !choice.boolVal },
                      ],
                      answer_key: {
                        ...answerKey,
                        correct_option_ids: [choice.id],
                        boolean_answer: choice.boolVal,
                      },
                    })
                  }
                >
                  {active ? '✓ ' : ''}
                  {choice.label}
                </Btn>
              );
            })}
          </div>
        </Field>
      )}

      {qType === 'FILL_BLANK' && (
        <>
          <Field
            label="Các đáp án chấp nhận (mỗi dòng một cách viết đúng)"
            hint="Ví dụ: 3/4, 0.75, 0,75 hoặc $\\frac{3}{4}$ đều được tính đúng nếu liệt kê trên từng dòng."
          >
            <LatexInputControl
              as="textarea"
              rows={3}
              allowBareLatex
              hideDefaultPreview
              disabled={disabled}
              value={rawAcceptedTexts}
              onChange={(nextRaw) => {
                setRawAcceptedTexts(nextRaw);
                onChange({
                  ...value,
                  answer_key: {
                    ...answerKey,
                    accepted_texts: nextRaw
                      .split(/\r?\n/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                });
              }}
              placeholder={'0,75\n0.75\n$\\frac{3}{4}$'}
              toggleLabel="LaTeX cho đáp án"
            />
            {(answerKey.accepted_texts || []).some((t) => /[$\\^_{}]/.test(t)) && (
              <div className="latex-preview-box" style={{ marginTop: 6 }} aria-live="polite">
                <span className="latex-preview-box__label">Xem trước các đáp án chấp nhận</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  {(answerKey.accepted_texts || []).map((t, idx) => (
                    <span key={idx} className="t-small" style={{ color: 'var(--text-primary)' }}>
                      <MathText text={t} allowBareLatex />
                    </span>
                  ))}
                </div>
              </div>
            )}
          </Field>
          <label className="ls-check-row">
            <input
              type="checkbox"
              disabled={disabled}
              checked={Boolean(answerKey.case_sensitive)}
              onChange={(e) =>
                onChange({
                  ...value,
                  answer_key: { ...answerKey, case_sensitive: e.target.checked },
                })
              }
            />
            <span>Phân biệt chữ hoa và chữ thường</span>
          </label>
        </>
      )}

      {qType === 'SHORT_ANSWER' && (
        <div className="t-form-grid">
          <Field
            label="Từ khóa trọng tâm để chấm gợi ý (cách nhau bởi dấu phẩy)"
            hint="Để trống nếu chỉ thu thập câu trả lời tự do."
          >
            <input
              className="t-input"
              disabled={disabled}
              value={(answerKey.keywords || []).join(', ')}
              onChange={(e) =>
                onChange({
                  ...value,
                  answer_key: {
                    ...answerKey,
                    keywords: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                })
              }
              placeholder="Ví dụ: mẫu số chung, quy đồng"
            />
          </Field>
          <Field label="Đáp án mẫu tham khảo">
            <LatexInputControl
              as="input"
              allowBareLatex
              disabled={disabled}
              value={answerKey.sample_answer || ''}
              onChange={(next) =>
                onChange({
                  ...value,
                  answer_key: { ...answerKey, sample_answer: next },
                })
              }
              placeholder="Gợi ý trình bày chuẩn cho học viên (hỗ trợ $...$ cho LaTeX)…"
              toggleLabel="LaTeX cho đáp án mẫu"
            />
          </Field>
        </div>
      )}

      <Field label="Giải thích chi tiết (hiển thị sau khi học viên nộp bài)">
        <LatexInputControl
          as="textarea"
          rows={2}
          disabled={disabled}
          value={value.explanation || ''}
          onChange={(next) => onChange({ ...value, explanation: next })}
          placeholder="Giải thích ngắn gọn vì sao đáp án này đúng…"
          toggleLabel="LaTeX cho giải thích"
        />
      </Field>
    </div>
  );
};

// ------------------------------------------------------------------ Question Bank Modal

export const QuestionBankModal: React.FC<{
  courseId: string;
  canEdit: boolean;
  onPickQuestion?: (item: QuestionBankItem) => void;
  onClose: () => void;
}> = ({ courseId, canEdit, onPickQuestion, onClose }) => {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('');
  const debouncedQ = useDebounced(search, 250);

  const bankReq = useAsync(
    () =>
      teachingApi.questionBank(courseId, {
        q: debouncedQ || undefined,
        question_type: (filterType as QuestionType) || undefined,
      }),
    [courseId, debouncedQ, filterType]
  );

  const [editingItem, setEditingItem] = useState<Partial<QuestionBankItem> | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuestionBankItem | null>(null);

  const startCreate = () => {
    const spec = createDefaultQuestionSpec('SINGLE_CHOICE');
    setFormErr(null);
    setEditingItem({
      ...spec,
      difficulty: 'MEDIUM',
      tags: [],
    });
  };

  const handleSaveBankItem = async () => {
    if (!editingItem) return;
    if (!String(editingItem.prompt || '').trim()) {
      setFormErr('Vui lòng nhập nội dung câu hỏi.');
      return;
    }
    setSaving(true);
    setFormErr(null);
    try {
      if (editingItem.id && bankReq.data?.items.some((x) => x.id === editingItem.id)) {
        await teachingApi.updateQuestionBankItem(editingItem.id, editingItem);
        toast({ tone: 'success', title: 'Đã cập nhật câu hỏi trong ngân hàng' });
      } else {
        await teachingApi.createQuestionBankItem(courseId, editingItem);
        toast({ tone: 'success', title: 'Đã lưu câu hỏi mới vào ngân hàng' });
      }
      setEditingItem(null);
      bankReq.reload();
    } catch (e) {
      setFormErr(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={onPickQuestion ? 'Chọn câu hỏi từ Ngân hàng câu hỏi' : 'Ngân hàng câu hỏi của khóa học'}
      onClose={onClose}
      width={840}
      footer={
        editingItem ? (
          <>
            <Btn variant="ghost" onClick={() => setEditingItem(null)} disabled={saving}>
              Quay lại danh sách
            </Btn>
            <Btn variant="primary" onClick={handleSaveBankItem} loading={saving}>
              Lưu vào ngân hàng
            </Btn>
          </>
        ) : (
          <Btn onClick={onClose}>Đóng</Btn>
        )
      }
    >
      {editingItem ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="t-form-grid">
            <Field label="Độ khó">
              <UiSelect
                className="t-input"
                value={editingItem.difficulty || 'MEDIUM'}
                onChange={(e) =>
                  setEditingItem({
                    ...editingItem,
                    difficulty: e.target.value as QuestionDifficulty,
                  })
                }
              >
                <option value="EASY">Dễ</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HARD">Khó</option>
                <option value="VERY_HARD">Rất khó</option>
              </UiSelect>
            </Field>
            <Field label="Nhãn chủ đề (cách nhau bởi dấu phẩy)">
              <input
                className="t-input"
                value={(editingItem.tags || []).join(', ')}
                onChange={(e) =>
                  setEditingItem({
                    ...editingItem,
                    tags: e.target.value
                      .split(',')
                      .map((t) => t.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="Ví dụ: phân số, hỗn số, ôn tập"
              />
            </Field>
          </div>

          <QuestionForm
            value={editingItem as QuestionSpec}
            courseId={courseId}
            onChange={(spec) => setEditingItem({ ...editingItem, ...spec })}
          />

          {formErr && (
            <p className="t-field__error" role="alert">
              {formErr}
            </p>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="t-toolbar">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Tìm theo nội dung câu hỏi…"
              label="Tìm câu hỏi trong ngân hàng"
            />
            <UiSelect
              className="t-input"
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              aria-label="Lọc theo loại câu hỏi"
            >
              <option value="">Tất cả loại câu hỏi</option>
              {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                <option key={t} value={t}>
                  {QUESTION_TYPE_LABELS[t]}
                </option>
              ))}
            </UiSelect>
            {(canEdit || bankReq.data?.can_edit) && (
              <Btn variant="primary" onClick={startCreate} icon={<IconPlus size={16} />}>
                Tạo câu hỏi mới
              </Btn>
            )}
          </div>

          {bankReq.loading && <Loading rows={3} />}
          {bankReq.error && <ErrorState error={bankReq.error} onRetry={bankReq.reload} />}

          {!bankReq.loading && !bankReq.error && (
            (bankReq.data?.items.length || 0) === 0 ? (
              <EmptyState
                title="Chưa có câu hỏi phù hợp"
                text="Tạo câu hỏi trong ngân hàng để tái sử dụng nhanh cho nhiều bài học và mốc tương tác trên video."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {(bankReq.data?.items || []).map((item) => (
                  <div key={item.id} className="ls-bank-card">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: '1 1 260px', minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Tone tone="info">{QUESTION_TYPE_LABELS[item.question_type] || 'Câu hỏi'}</Tone>
                        <Tone
                          tone={
                            item.difficulty === 'VERY_HARD'
                              ? 'danger'
                              : item.difficulty === 'HARD'
                              ? 'warning'
                              : item.difficulty === 'EASY'
                              ? 'success'
                              : 'info'
                          }
                        >
                          {DIFFICULTY_LABELS[item.difficulty] || 'Trung bình'}
                        </Tone>
                        <span className="t-sub tabular-nums">{item.points || 1} điểm</span>
                      </div>
                      <strong style={{ fontSize: 15 }}><MathText text={item.prompt} /></strong>
                      <QuestionMediaGallery
                        compact
                        items={item.media_items}
                        url={item.media_url}
                        mediaType={item.media_type}
                      />
                      {item.tags?.length > 0 && (
                        <span className="t-sub">Chủ đề: {item.tags.join(' · ')}</span>
                      )}
                    </div>
                    <div className="t-actions">
                      {onPickQuestion && (
                        <Btn
                          small
                          variant="primary"
                          onClick={() => {
                            onPickQuestion(item);
                            onClose();
                          }}
                        >
                          Chèn câu hỏi này
                        </Btn>
                      )}
                      {(canEdit || bankReq.data?.can_edit) && (
                        <>
                          <Btn small variant="ghost" onClick={() => setEditingItem({ ...item })}>
                            Sửa
                          </Btn>
                          <Btn small variant="danger" onClick={() => setDeleteTarget(item)}>
                            Xóa
                          </Btn>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Xóa câu hỏi khỏi ngân hàng?"
          message="Các bài học đã xuất bản trước đó vẫn giữ nguyên bản sao câu hỏi, nhưng bạn sẽ không còn chọn lại câu hỏi này cho bài mới."
          confirmLabel="Xóa câu hỏi"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            try {
              await teachingApi.deleteQuestionBankItem(deleteTarget.id);
              setDeleteTarget(null);
              toast({ tone: 'success', title: 'Đã xóa câu hỏi khỏi ngân hàng' });
              bankReq.reload();
            } catch (err) {
              toast({ tone: 'error', title: 'Không xóa được câu hỏi', detail: errMsg(err) });
            }
          }}
        />
      )}
    </Modal>
  );
};
