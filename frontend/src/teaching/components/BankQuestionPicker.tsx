import React, { useMemo, useState } from 'react';
import { BankQuestionRow, QuestionType, masterApi } from '../api';
import { IconCheck, IconEye } from './Icons';
import {
  Btn,
  EmptyState,
  ErrorState,
  Loading,
  SearchInput,
  SegmentedControl,
  UiSelect,
  fmtScore,
  label,
  normalizeViText,
  useAsync,
} from '../ui';
import { MathText } from './LatexSupport';

const DIFFICULTY_LABELS: Record<string, string> = {
  EASY: 'Dễ',
  MEDIUM: 'Trung bình',
  HARD: 'Khó',
  VERY_HARD: 'Rất khó',
};

export interface BankQuestionAttachment {
  kind: 'BANK_QUESTION' | 'INLINE_ESSAY';
  bank_question_id: string;
  prompt: string;
  question_type: QuestionType;
  points: number;
  options: Array<{ id: string; text: string }>;
  sample_answer?: string;
}

const OPTION_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function toBankQuestionAttachment(q: BankQuestionRow): BankQuestionAttachment {
  return {
    kind: 'BANK_QUESTION',
    bank_question_id: q.id,
    prompt: q.prompt,
    question_type: q.question_type,
    points: Number(q.points) || 1,
    options: (q.options || []).map((opt) => ({ id: opt.id, text: opt.text })),
  };
}

export function extractBankQuestionAttachments(raw: unknown): BankQuestionAttachment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => {
      if (!item || typeof item !== 'object') return false;
      const k = (item as { kind?: unknown }).kind;
      return k === 'BANK_QUESTION' || k === 'INLINE_ESSAY' || 'prompt' in item;
    })
    .map((item, idx) => {
      const rawKind = (item as { kind?: unknown }).kind;
      const kind: 'BANK_QUESTION' | 'INLINE_ESSAY' = rawKind === 'INLINE_ESSAY' ? 'INLINE_ESSAY' : 'BANK_QUESTION';
      return {
        kind,
        bank_question_id: String(item.bank_question_id || (kind === 'INLINE_ESSAY' ? `inline_${idx + 1}` : '')),
        prompt: String(item.prompt || ''),
        question_type: (item.question_type as QuestionType) || (kind === 'INLINE_ESSAY' ? 'SHORT_ANSWER' : 'SINGLE_CHOICE'),
        points: Number(item.points) || 1,
        options: Array.isArray(item.options)
          ? item.options.map((opt) => ({
              id: String((opt as { id?: unknown })?.id || ''),
              text: String((opt as { text?: unknown })?.text || ''),
            }))
          : [],
        ...(typeof item.sample_answer === 'string' && item.sample_answer.trim()
          ? { sample_answer: item.sample_answer.trim() }
          : {}),
      };
    })
    .filter((item) => Boolean(item.prompt));
}

export function formatQuestionsForInstructions(items: BankQuestionAttachment[]): string {
  return items
    .map((item, idx) => {
      const header = `Câu ${idx + 1} (${item.points} điểm): ${item.prompt}`;
      if (!item.options.length) return header;
      const lines = item.options.map((opt, optIdx) => {
        const prefix = OPTION_LETTERS[optIdx] || String(optIdx + 1);
        return `   ${prefix}. ${opt.text}`;
      });
      return `${header}\n${lines.join('\n')}`;
    })
    .join('\n\n');
}

export function mergeInstructionsWithQuestions(manualText: string, items: BankQuestionAttachment[]): string {
  const trimmed = manualText.trim();
  if (items.length === 0) return trimmed;
  const firstPrompt = items[0]?.prompt.trim();
  if (firstPrompt && trimmed.includes(firstPrompt)) return trimmed;
  const block = formatQuestionsForInstructions(items);
  return trimmed ? `${trimmed}\n\n${block}` : block;
}

export interface BankQuestionPickerProps {
  courseId?: string;
  lessonId?: string;
  selected: BankQuestionAttachment[];
  onChange: (next: BankQuestionAttachment[]) => void;
  onInsertPrompt?: (text: string, totalPoints: number) => void;
  embedded?: boolean;
  maxHeight?: number | string;
  fillHeight?: boolean;
}

export const BankQuestionPicker: React.FC<BankQuestionPickerProps> = ({
  courseId,
  lessonId,
  selected,
  onChange,
  embedded = false,
  maxHeight = 260,
  fillHeight = false,
}) => {
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'lesson' | 'all'>(lessonId ? 'lesson' : 'all');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [previewId, setPreviewId] = useState<string | null>(null);

  const req = useAsync(
    () => (courseId ? masterApi.listQuestionBank({ course_id: courseId, page: 1, page_size: 200 }) : Promise.resolve(null)),
    [courseId]
  );

  const allItems = useMemo(() => req.data?.items || [], [req.data?.items]);
  const selectedIds = useMemo(() => new Set(selected.map((s) => s.bank_question_id)), [selected]);
  const totalPoints = useMemo(() => selected.reduce((sum, s) => sum + (Number(s.points) || 0), 0), [selected]);

  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    for (const q of allItems) {
      if (q.question_type) set.add(q.question_type);
    }
    return Array.from(set);
  }, [allItems]);

  const lessonMatchCount = useMemo(() => {
    if (!lessonId) return 0;
    return allItems.filter((row) => row.lesson_id === lessonId).length;
  }, [allItems, lessonId]);

  const showScopeToggle = Boolean(lessonId && lessonMatchCount > 0 && lessonMatchCount < allItems.length);
  const effectiveScopeFilter: 'lesson' | 'all' = showScopeToggle && scopeFilter === 'lesson' ? 'lesson' : 'all';

  const filteredItems = useMemo(() => {
    const q = normalizeViText(search.trim());
    return allItems.filter((row) => {
      if (effectiveScopeFilter === 'lesson' && lessonId && row.lesson_id !== lessonId) return false;
      if (difficultyFilter && row.difficulty !== difficultyFilter) return false;
      if (typeFilter && row.question_type !== typeFilter) return false;
      if (!q) return true;
      return (
        normalizeViText(row.prompt || '').includes(q) ||
        normalizeViText(row.lesson_title || '').includes(q) ||
        normalizeViText(row.chapter_title || '').includes(q)
      );
    });
  }, [allItems, search, effectiveScopeFilter, lessonId, difficultyFilter, typeFilter]);

  const hasActiveFilter = Boolean(search.trim() || difficultyFilter || typeFilter);

  const toggleQuestion = (row: BankQuestionRow) => {
    if (selectedIds.has(row.id)) {
      onChange(selected.filter((s) => s.bank_question_id !== row.id));
    } else {
      onChange([...selected, toBankQuestionAttachment(row)]);
    }
  };

  const handleSelectAllFiltered = () => {
    if (filteredItems.length === 0) return;
    const next = [...selected];
    const seen = new Set(selectedIds);
    for (const row of filteredItems) {
      if (!seen.has(row.id)) {
        seen.add(row.id);
        next.push(toBankQuestionAttachment(row));
      }
    }
    onChange(next);
  };

  const handleClearFilters = () => {
    setSearch('');
    setDifficultyFilter('');
    setTypeFilter('');
    setScopeFilter('all');
  };

  const hasPreviewableDetail = (row: BankQuestionRow) =>
    Boolean(
      (row.options && row.options.length > 0) ||
        row.answer_key?.sample_answer ||
        row.answer_key?.boolean_answer !== undefined ||
        (row.answer_key?.accepted_texts && row.answer_key.accepted_texts.length > 0) ||
        row.explanation
    );

  if (!courseId) return null;

  const content = (
    <>
      {!embedded && (
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <span className="t-field__label">Lấy câu hỏi từ Ngân hàng câu hỏi (tùy chọn)</span>
            <div className="t-sub tabular-nums">
              {selected.length > 0
                ? `Đã chọn ${selected.length} câu · Tổng ${fmtScore(totalPoints)} điểm`
                : 'Chọn nhanh các câu hỏi có sẵn để gắn vào đề bài tập'}
            </div>
          </div>
          {selected.length > 0 && (
            <Btn type="button" variant="ghost" small onClick={() => onChange([])}>
              Bỏ chọn ({selected.length})
            </Btn>
          )}
        </div>
      )}

      {/* Thanh lọc 2 hàng cân đối */}
      <div className="ab-picker-toolbar">
        <div className="ab-picker-toolbar__row">
          <div style={{ flex: '1 1 220px', minWidth: 180 }}>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Tìm theo nội dung câu hỏi, tên bài..."
              label="Tìm câu hỏi trong ngân hàng"
            />
          </div>
          {filteredItems.length > 0 && (
            <Btn type="button" small variant="secondary" onClick={handleSelectAllFiltered}>
              Chọn đang lọc ({filteredItems.length})
            </Btn>
          )}
        </div>

        {(showScopeToggle || allItems.length > 0) && (
          <div className="ab-picker-toolbar__row">
            {showScopeToggle && (
              <SegmentedControl<'lesson' | 'all'>
                ariaLabel="Phạm vi câu hỏi"
                size="sm"
                value={effectiveScopeFilter}
                onChange={setScopeFilter}
                options={[
                  { value: 'lesson', label: `Bài đang chọn (${lessonMatchCount})` },
                  { value: 'all', label: `Cả môn (${allItems.length})` },
                ]}
              />
            )}
            <UiSelect
              className="t-input"
              style={{ width: 148 }}
              value={difficultyFilter}
              aria-label="Lọc theo mức độ khó"
              onChange={(e) => setDifficultyFilter(e.target.value)}
            >
              <option value="">Tất cả mức độ</option>
              <option value="EASY">Dễ</option>
              <option value="MEDIUM">Trung bình</option>
              <option value="HARD">Khó</option>
              <option value="VERY_HARD">Rất khó</option>
            </UiSelect>
            {availableTypes.length > 1 && (
              <UiSelect
                className="t-input"
                style={{ width: 170 }}
                value={typeFilter}
                aria-label="Lọc theo loại câu hỏi"
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="">Tất cả loại câu</option>
                {availableTypes.map((qt) => (
                  <option key={qt} value={qt}>
                    {label('questionType', qt)}
                  </option>
                ))}
              </UiSelect>
            )}
            {hasActiveFilter && (
              <Btn type="button" small variant="ghost" onClick={handleClearFilters}>
                Xóa lọc
              </Btn>
            )}
          </div>
        )}
      </div>

      {req.loading && <Loading rows={3} />}
      {!req.loading && req.error && <ErrorState error={req.error} onRetry={req.reload} />}
      {!req.loading && !req.error && filteredItems.length === 0 && (
        <EmptyState
          title="Chưa có câu hỏi phù hợp"
          text={
            hasActiveFilter || effectiveScopeFilter === 'lesson'
              ? 'Thử xóa bộ lọc hoặc chuyển sang "Cả môn" để xem thêm câu hỏi.'
              : 'Chưa có câu hỏi phù hợp trong giáo trình này.'
          }
          action={
            hasActiveFilter || (effectiveScopeFilter === 'lesson' && allItems.length > 0) ? (
              <Btn type="button" small variant="secondary" onClick={handleClearFilters}>
                Hiển thị tất cả câu hỏi
              </Btn>
            ) : undefined
          }
        />
      )}
      {!req.loading && !req.error && filteredItems.length > 0 && (
        <div
          className={`ab-picker-list${fillHeight ? ' ab-picker-list--fill' : ''}`}
          style={fillHeight ? undefined : { maxHeight }}
        >
          {filteredItems.map((row) => {
            const checked = selectedIds.has(row.id);
            const isPreviewOpen = previewId === row.id;
            const canPreview = hasPreviewableDetail(row);
            const correctIds = new Set(row.answer_key?.correct_option_ids || []);
            return (
              <div key={row.id} className={`ab-picker-item${checked ? ' is-selected' : ''}`}>
                <div className="ab-picker-item__head">
                  <label className="ab-picker-item__label">
                    <input
                      type="checkbox"
                      className="ab-picker-item__check"
                      checked={checked}
                      onChange={() => toggleQuestion(row)}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.45 }}>
                        <MathText text={row.prompt} />
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          marginTop: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span className="em-qbadge em-qbadge--type">
                          {label('questionType', row.question_type)}
                        </span>
                        <span className="em-qbadge em-qbadge--diff" data-level={row.difficulty || 'MEDIUM'}>
                          {DIFFICULTY_LABELS[row.difficulty] || 'Trung bình'}
                        </span>
                        <span className="em-qbadge em-qbadge--points tabular-nums">
                          {fmtScore(row.points || 1)} điểm
                        </span>
                        {effectiveScopeFilter === 'all' && showScopeToggle && row.lesson_title && (
                          <span className="t-small t-muted" style={{ fontSize: 12 }}>
                            · {row.lesson_title}
                          </span>
                        )}
                      </div>
                    </div>
                  </label>
                  {canPreview && (
                    <button
                      type="button"
                      className={`ab-picker-item__preview-btn${isPreviewOpen ? ' is-open' : ''}`}
                      aria-expanded={isPreviewOpen}
                      aria-label={isPreviewOpen ? 'Ẩn xem nhanh đáp án' : 'Xem nhanh đáp án'}
                      title={isPreviewOpen ? 'Ẩn xem nhanh' : 'Xem nhanh đáp án'}
                      onClick={() => setPreviewId((prev) => (prev === row.id ? null : row.id))}
                    >
                      <IconEye size={15} />
                    </button>
                  )}
                </div>

                {isPreviewOpen && (
                  <div className="ab-picker-preview">
                    {row.options && row.options.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {row.options.map((opt, idx) => {
                          const isCorrect = correctIds.has(opt.id);
                          const letter = OPTION_LETTERS[idx] || String(idx + 1);
                          return (
                            <div
                              key={opt.id || idx}
                              className={`ab-picker-preview__opt${isCorrect ? ' is-correct' : ''}`}
                            >
                              <span style={{ flexShrink: 0, fontWeight: 700 }}>{letter}.</span>
                              <span style={{ flex: 1, minWidth: 0 }}>
                                <MathText text={opt.text} />
                              </span>
                              {isCorrect && <IconCheck size={13} />}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {row.answer_key?.boolean_answer !== undefined && (
                      <div className="ab-picker-preview__opt is-correct">
                        <span>Đáp án đúng: {row.answer_key.boolean_answer ? 'Đúng' : 'Sai'}</span>
                      </div>
                    )}
                    {row.answer_key?.accepted_texts && row.answer_key.accepted_texts.length > 0 && (
                      <div className="t-small" style={{ color: 'var(--text-secondary)' }}>
                        <strong>Đáp án chấp nhận:</strong> {row.answer_key.accepted_texts.join(' / ')}
                      </div>
                    )}
                    {row.answer_key?.sample_answer && (
                      <div className="t-small" style={{ color: 'var(--text-secondary)' }}>
                        <strong>Gợi ý đáp án:</strong> <MathText text={row.answer_key.sample_answer} />
                      </div>
                    )}
                    {row.explanation && (
                      <div className="t-small t-muted">
                        <strong>Giải thích:</strong> <MathText text={row.explanation} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {req.data && req.data.total > allItems.length && (
        <div className="t-small t-muted tabular-nums">
          Đang hiển thị {allItems.length} / {req.data.total} câu hỏi trong môn học. Dùng ô tìm kiếm hoặc bộ lọc để thu hẹp.
        </div>
      )}
    </>
  );

  if (embedded) {
    return (
      <div className={`ab-picker-root${fillHeight ? ' ab-picker-root--fill' : ''}`}>
        {content}
      </div>
    );
  }

  return (
    <div
      className="t-field t-field--wide"
      style={{
        padding: 12,
        borderRadius: 'var(--radius-md)',
        background: 'var(--bg-surface-subtle)',
        border: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      {content}
    </div>
  );
};
