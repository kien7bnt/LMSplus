/**
 * Ngăn kéo trượt phải xem nhanh chi tiết Câu hỏi, Đáp án, Lời giải & Thống kê định cỡ (Item Analysis)
 * Không cần rời khỏi danh sách bảng giống EduMate.
 */
import React, { useEffect, useState } from 'react';
import { masterApi, type BankQuestionRow } from '../api';
import { MathText } from './LatexSupport';
import { MatchingConnectBoard } from './MatchingConnectBoard';
import { evaluateQuestionCalibration } from './questionCalibration';
import { QuestionMediaPreview } from './QuestionMediaControl';
import { StudentQuestionMediaList } from './StudentQuestionInputs';
import {
  EMPTY_KNOWLEDGE_MAPPING,
  KnowledgeMappingFields,
  KnowledgeMappingValue,
} from './KnowledgeMappingFields';
import { Badge, Btn, Tone, errMsg, fmtDateTime, label, useAsync, useToast } from '../ui';

interface QuestionDetailDrawerProps {
  question: BankQuestionRow | null;
  canEdit?: boolean;
  onClose: () => void;
  onOpenWorkflow?: (assetId: string) => void;
  onOpenShare?: (assetId: string) => void;
  onEdit?: (question: BankQuestionRow) => void;
  onScanDuplicates?: (prompt: string, courseId?: string) => void;
  onMappingSaved?: () => void;
}

export const QuestionDetailDrawer: React.FC<QuestionDetailDrawerProps> = ({
  question,
  canEdit = false,
  onClose,
  onOpenWorkflow,
  onOpenShare,
  onEdit,
  onScanDuplicates,
  onMappingSaved,
}) => {
  const toast = useToast();
  const mappingReq = useAsync(
    () => (question?.id ? masterApi.getQuestionKnowledgeMapping(question.id) : Promise.resolve(null)),
    [question?.id]
  );
  const [editingMapping, setEditingMapping] = useState(false);
  const [savingMapping, setSavingMapping] = useState(false);
  const [parentMapDraft, setParentMapDraft] = useState<KnowledgeMappingValue>(EMPTY_KNOWLEDGE_MAPPING);
  const [childMapDrafts, setChildMapDrafts] = useState<Record<string, KnowledgeMappingValue>>({});

  useEffect(() => {
    setEditingMapping(false);
    const data = mappingReq.data;
    if (!data) return;
    setParentMapDraft({
      primary_kc_id: data.parent_mapping?.primary_kc_id || '',
      related_kc_ids: data.parent_mapping?.related_kc_ids || [],
      dimensions: data.parent_mapping?.dimensions || {},
    });
    const nextCh: Record<string, KnowledgeMappingValue> = {};
    for (const [cid, cm] of Object.entries(data.child_mappings || {})) {
      nextCh[cid] = {
        primary_kc_id: cm.primary_kc_id || '',
        related_kc_ids: cm.related_kc_ids || [],
        dimensions: cm.dimensions || {},
      };
    }
    setChildMapDrafts(nextCh);
  }, [mappingReq.data, question?.id]);

  const handleSaveDrawerMapping = async () => {
    if (!question) return;
    setSavingMapping(true);
    try {
      if (question.question_type === 'QUESTION_GROUP') {
        const children: Record<string, { primary_kc_id: string | null; related_kc_ids: string[]; dimensions: Record<string, string | string[]> }> = {};
        (question.child_questions || []).forEach((cq, cIdx) => {
          const cid = cq.id || String(cIdx);
          const m = childMapDrafts[cid];
          if (m) {
            children[cid] = {
              primary_kc_id: m.primary_kc_id || null,
              related_kc_ids: m.related_kc_ids || [],
              dimensions: m.dimensions || {},
            };
          }
        });
        await masterApi.saveQuestionKnowledgeMapping(question.id, { children });
      } else {
        await masterApi.saveQuestionKnowledgeMapping(question.id, {
          primary_kc_id: parentMapDraft.primary_kc_id || null,
          related_kc_ids: parentMapDraft.related_kc_ids || [],
          dimensions: parentMapDraft.dimensions || {},
        });
      }
      toast({ tone: 'success', title: 'Đã cập nhật ánh xạ kiến thức' });
      setEditingMapping(false);
      mappingReq.reload();
      onMappingSaved?.();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu ánh xạ', detail: errMsg(ex) });
    } finally {
      setSavingMapping(false);
    }
  };
  useEffect(() => {
    if (!question) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [question, onClose]);

  if (!question) return null;

  const opts = Array.isArray(question.options) ? question.options : [];
  const correctIds = new Set<string>(
    Array.isArray(question.answer_key?.correct_option_ids)
      ? question.answer_key.correct_option_ids.map(String)
      : opts.filter((o) => o.is_correct).map((o) => o.id)
  );
  const calEval = evaluateQuestionCalibration({
    difficulty: question.difficulty,
    responseCount: question.response_count,
    correctCount: question.correct_count,
    actualDifficulty: question.actual_difficulty,
  });

  return (
    <div
      className="em-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Chi tiết câu hỏi ngân hàng"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="em-drawer">
        <div className="em-drawer__head">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', minWidth: 0 }}>
            {question.asset_code && <span className="edu-code tabular-nums">{question.asset_code}</span>}
            <Badge kind="bankScope" value={question.bank_scope || 'TEACHING_BANK'} />
            <Badge kind="assetWorkflow" value={question.workflow_status || 'DRAFT'} />
            <span className="edu-code tabular-nums">v{question.current_version || 1}</span>
          </div>
          <Btn small variant="ghost" onClick={onClose} aria-label="Đóng chi tiết câu hỏi">
            Đóng
          </Btn>
        </div>

        <div className="em-drawer__body">
          {/* Meta Chips */}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="edu-code">{label('questionType', question.question_type)}</span>
            <span className="em-diff-dot" data-level={question.difficulty || 'MEDIUM'} title="Nhãn độ khó ban đầu của câu hỏi">
              Độ khó ban đầu: {label('difficulty', question.difficulty || 'MEDIUM')}
            </span>
            <span className="edu-code tabular-nums">{question.points} điểm</span>
          </div>

          {/* Nội dung câu hỏi */}
          <div>
            <div className="t-small t-muted" style={{ fontWeight: 700, marginBottom: 6 }}>
              Nội dung câu hỏi
            </div>
            <div
              style={{
                padding: 16,
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface-subtle)',
                fontSize: 15,
                lineHeight: 1.6,
                maxWidth: '72ch',
              }}
            >
              {question.question_type === 'QUESTION_GROUP' && question.group_title && (
                <div style={{ fontWeight: 700, marginBottom: 6, color: 'var(--brand-ink)' }}>
                  {question.group_title}
                </div>
              )}
              <MathText
                text={
                  question.question_type === 'FILL_BLANK'
                    ? question.prompt.replace(/\[([^\]]+)\]/g, ' [ ___ ] ')
                    : question.prompt
                }
              />
              <StudentQuestionMediaList q={question} style={{ marginTop: 8 }} />
            </div>
          </div>

          {/* Đáp án */}
          {(question.question_type === 'SINGLE_CHOICE' ||
            question.question_type === 'MULTIPLE_CHOICE' ||
            question.question_type === 'TRUE_FALSE') &&
            opts.length > 0 && (
              <div>
                <div className="t-small t-muted" style={{ fontWeight: 700, marginBottom: 8 }}>
                  Phương án trả lời ({opts.length})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {opts.map((opt, idx) => {
                    const isCorr = Boolean(opt.is_correct) || correctIds.has(opt.id);
                    return (
                      <div key={opt.id || idx} className={`em-option-box ${isCorr ? 'is-correct' : ''}`}>
                        <span className="edu-code tabular-nums" style={{ flexShrink: 0 }}>
                          {String.fromCharCode(65 + idx)}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: isCorr ? 700 : 400, color: 'var(--text-primary)' }}>
                            <MathText text={opt.text} />
                          </div>
                          {opt.media_url && <QuestionMediaPreview url={opt.media_url} mediaType={opt.media_type} compact />}
                          {opt.feedback && (
                            <div className="t-small t-muted" style={{ marginTop: 4 }}>
                              {opt.feedback}
                            </div>
                          )}
                        </div>
                        {isCorr && <span className="edu-code">Đúng</span>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          {question.question_type === 'ORDERING' && (
            <div>
              <div className="t-small t-muted" style={{ fontWeight: 700, marginBottom: 8 }}>
                Cụm từ &amp; Câu đáp án đúng
              </div>
              <div className="em-option-box is-correct" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
                {Array.isArray(question.answer_key?.ordering_items) && (
                  <div className="qd-chip-row">
                    {question.answer_key.ordering_items.map((tok, idx) => (
                      <span key={`${tok}-${idx}`} className="qd-order-chip">{tok}</span>
                    ))}
                  </div>
                )}
                <div>
                  <strong>Câu đúng:</strong>{' '}
                  <span style={{ color: 'var(--status-success)', fontWeight: 700 }}>
                    {question.answer_key?.correct_sentence || '—'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {question.question_type === 'MATCHING' && Array.isArray(question.answer_key?.left_items) && (
            <div>
              <div className="t-small t-muted" style={{ fontWeight: 700, marginBottom: 8 }}>
                Các cặp ghép đôi chuẩn
              </div>
              <MatchingConnectBoard
                leftItems={question.answer_key.left_items || []}
                rightItems={question.answer_key.right_items || []}
                pairs={question.answer_key.correct_pairs || []}
                readonly
                showSummary
              />
            </div>
          )}

          {question.question_type === 'QUESTION_GROUP' && Array.isArray(question.child_questions) && (
            <div>
              <div className="t-small t-muted" style={{ fontWeight: 700, marginBottom: 8 }}>
                Danh sách câu hỏi con ({question.child_questions.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {question.child_questions.map((cq, idx) => (
                  <div
                    key={cq.id || idx}
                    style={{
                      padding: 12,
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                      <strong>Câu con #{idx + 1} · {label('questionType', cq.question_type)}</strong>
                      <span className="t-small t-muted tabular-nums">{cq.points ?? 1}đ</span>
                    </div>
                    <MathText text={cq.prompt || ''} />
                    {Array.isArray(cq.options) && cq.options.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                        {cq.options.map((o, oi) => (
                          <span
                            key={o.id || oi}
                            className="t-small"
                            style={{
                              padding: '2px 8px',
                              borderRadius: 'var(--radius-xs)',
                              border: '1px solid var(--border-subtle)',
                              background: o.is_correct ? 'var(--edu-tint-success)' : 'var(--bg-surface-subtle)',
                              color: o.is_correct ? 'var(--status-success)' : 'var(--text-secondary)',
                              fontWeight: o.is_correct ? 700 : 400,
                            }}
                          >
                            {String.fromCharCode(65 + oi)}. {o.text}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {(question.question_type === 'FILL_BLANK' || question.question_type === 'SHORT_ANSWER') && (
            <div>
              <div className="t-small t-muted" style={{ fontWeight: 700, marginBottom: 8 }}>
                Đáp án / Từ khóa chấm điểm
              </div>
              <div className="em-option-box is-correct">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {Array.isArray(question.answer_key?.blanks) && question.answer_key.blanks.length > 0 ? (
                    question.answer_key.blanks.map((b) => (
                      <div key={b.index}>
                        <strong className="tabular-nums">Ô #{b.index}:</strong>{' '}
                        <strong>{(b.acceptable_answers || []).join(' | ')}</strong>
                      </div>
                    ))
                  ) : (
                    Array.isArray(question.answer_key?.accepted_texts) && question.answer_key.accepted_texts.length > 0 && (
                      <div>Chấp nhận: <strong>{question.answer_key.accepted_texts.join(' | ')}</strong></div>
                    )
                  )}
                  {Array.isArray(question.answer_key?.keywords) && question.answer_key.keywords.length > 0 && (
                    <div>Từ khóa: <strong>{question.answer_key.keywords.join(', ')}</strong></div>
                  )}
                  {question.answer_key?.sample_answer && (
                    <div>Đáp án mẫu: <MathText text={String(question.answer_key.sample_answer)} /></div>
                  )}
                  {!question.answer_key?.blanks?.length &&
                    !question.answer_key?.accepted_texts?.length &&
                    !question.answer_key?.keywords?.length &&
                    !question.answer_key?.sample_answer && (
                      <span className="t-small t-muted">Giảng viên chấm tự luận trực tiếp.</span>
                    )}
                </div>
              </div>
            </div>
          )}

          {/* Giải thích */}
          {question.explanation && (
            <div className="m-semantic-notice" data-tone="info" style={{ padding: 12 }}>
              <strong>Giải thích đáp án:</strong>
              <div style={{ marginTop: 4, maxWidth: '72ch' }}>
                <MathText text={question.explanation} />
              </div>
            </div>
          )}

          {/* Định cỡ câu hỏi — chỉ hiển thị số lượt làm, tỷ lệ đúng và đánh giá; không chuyển lại nhãn độ khó ban đầu */}
          <div
            style={{
              padding: 16,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13 }}>Định cỡ câu hỏi</strong>
              <span className="em-qbadge em-qbadge--cal" data-tone={calEval.tone}>
                {calEval.shortAssessment}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <div className="t-small t-muted">Số lượt làm</div>
                <strong className="tabular-nums" style={{ fontSize: 18 }}>{calEval.responseCount}</strong>
              </div>
              <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <div className="t-small t-muted">Tỷ lệ đúng</div>
                <strong className="tabular-nums" style={{ fontSize: 18 }}>
                  {calEval.correctRatePct !== null ? `${calEval.correctRatePct}%` : '—'}
                </strong>
              </div>
            </div>
            <div
              className="m-semantic-notice"
              data-tone={calEval.tone === 'neutral' ? undefined : calEval.tone}
              style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 4 }}
            >
              <div>
                <strong>Đánh giá:</strong> {calEval.fullAssessment}
              </div>
              <div className="t-small t-muted">
                Nhãn độ khó ban đầu: <strong>{calEval.initialDifficultyLabel}</strong> (không chuyển lại nhãn độ khó ban đầu).
              </div>
            </div>
            {question.last_calibrated_at && (
              <div className="t-small t-muted tabular-nums">
                Cập nhật gần nhất: {fmtDateTime(question.last_calibrated_at)}
              </div>
            )}
          </div>

          {/* Ánh xạ kiến thức (Học tập thông minh — cho phép gắn cả khi câu hỏi đã Chính thức) */}
          {mappingReq.data?.li_enabled && mappingReq.data.effective_config?.taxonomy && (
            <div
              style={{
                padding: 14,
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 13 }}>Kiến thức &amp; Chiều đánh giá</strong>
                {canEdit && (
                  <Btn small variant="secondary" onClick={() => setEditingMapping((v) => !v)}>
                    {editingMapping ? 'Hủy sửa' : 'Chỉnh sửa ánh xạ'}
                  </Btn>
                )}
              </div>

              {editingMapping ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {question.question_type === 'QUESTION_GROUP' ? (
                    (question.child_questions || []).map((cq, cIdx) => {
                      const cid = cq.id || String(cIdx);
                      return (
                        <KnowledgeMappingFields
                          key={cid}
                          compact
                          courseId={question.course_id || ''}
                          lessonId={question.lesson_id || undefined}
                          effectiveConfig={mappingReq.data?.effective_config}
                          title={`Câu con #${cIdx + 1}`}
                          value={childMapDrafts[cid] || EMPTY_KNOWLEDGE_MAPPING}
                          onChange={(next) => setChildMapDrafts((prev) => ({ ...prev, [cid]: next }))}
                        />
                      );
                    })
                  ) : (
                    <KnowledgeMappingFields
                      courseId={question.course_id || ''}
                      lessonId={question.lesson_id || undefined}
                      effectiveConfig={mappingReq.data?.effective_config}
                      value={parentMapDraft}
                      onChange={setParentMapDraft}
                    />
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <Btn small variant="primary" loading={savingMapping} onClick={handleSaveDrawerMapping}>
                      Lưu ánh xạ
                    </Btn>
                  </div>
                </div>
              ) : (
                <div className="t-small" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {question.question_type === 'QUESTION_GROUP' ? (
                    (question.child_questions || []).map((cq, cIdx) => {
                      const cid = cq.id || String(cIdx);
                      const cm = mappingReq.data?.child_mappings?.[cid];
                      const kcObj = cm
                        ? mappingReq.data?.effective_config?.taxonomy?.components.find((k) => k.id === cm.primary_kc_id)
                        : null;
                      return (
                        <div key={cid} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <span>Câu con #{cIdx + 1}:</span>
                          <Tone tone={kcObj ? 'info' : 'warning'}>{kcObj ? (kcObj.display_name || kcObj.name) : 'Chưa gắn kiến thức'}</Tone>
                        </div>
                      );
                    })
                  ) : mappingReq.data.parent_mapping ? (
                    (() => {
                      const pm = mappingReq.data.parent_mapping;
                      const kcObj = mappingReq.data.effective_config?.taxonomy?.components.find((k) => k.id === pm.primary_kc_id);
                      const dimsSchema = mappingReq.data.effective_config?.profile_version?.dimensions_schema || [];
                      const dimEntries = Object.entries(pm.dimensions || {});
                      const formatDimVal = (dimKey: string, val: unknown) => {
                        const schema = dimsSchema.find((d) => d.key === dimKey);
                        const vals = Array.isArray(val) ? val : [val];
                        return vals
                          .map((raw) => {
                            const str = String(raw);
                            const opt = (schema?.values || schema?.options || []).find(
                              (o) => String(o.code ?? o.value) === str
                            );
                            if (opt?.label) return opt.label;
                            return str.replace(/^PART_(\d+)$/, 'Part $1').replace(/_/g, ' ');
                          })
                          .join(', ');
                      };
                      return (
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                          <Tone tone="info">{kcObj?.display_name || kcObj?.name || 'Đã gắn kiến thức'}</Tone>
                          {dimEntries.map(([dk, dv]) => (
                            <Tone key={dk} tone="neutral">
                              {formatDimVal(dk, dv)}
                            </Tone>
                          ))}
                        </div>
                      );
                    })()
                  ) : (
                    <span className="t-muted">Câu hỏi chưa được phân loại kiến thức.</span>
                  )}
                  <span className="t-muted">Lưu ánh xạ không làm thay đổi nội dung hay trạng thái Chính thức của câu hỏi.</span>
                </div>
              )}
            </div>
          )}

          {/* Vị trí cây nội dung */}
          <div className="t-small t-muted" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div>
              <strong>Vị trí:</strong> {question.course_code} — {question.course_title}
              {question.topic_title ? ` › ${question.topic_title}` : ''}
              {question.chapter_title ? ` › ${question.chapter_title}` : ''}
              {question.lesson_title ? ` › ${question.lesson_title}` : ''}
            </div>
            <div className="tabular-nums">
              Số lần ra đề: {Number(question.usage_count || 0)} · Cập nhật: {fmtDateTime(question.updated_at)}
            </div>
          </div>
        </div>

        <div className="em-drawer__foot">
          {onScanDuplicates && (
            <Btn
              small
              variant="ghost"
              onClick={() => onScanDuplicates(question.prompt, question.course_id || undefined)}
            >
              Quét trùng
            </Btn>
          )}
          {question.asset_id && onOpenShare && (
            <Btn small variant="ghost" onClick={() => onOpenShare(question.asset_id!)}>
              Liên kết &amp; Chia sẻ
            </Btn>
          )}
          {canEdit && onEdit && (
            <Btn small variant="secondary" onClick={() => onEdit(question)}>
              Sửa nội dung
            </Btn>
          )}
          {question.asset_id && onOpenWorkflow && (
            <Btn small variant="primary" onClick={() => onOpenWorkflow(question.asset_id!)}>
              Quy trình &amp; Phiên bản
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
};
