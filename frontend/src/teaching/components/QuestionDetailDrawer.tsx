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
import { Badge, Btn, fmtDateTime, label, lockBodyScroll, unlockBodyScroll } from '../ui';
import { IconX } from './Icons';

interface QuestionDetailDrawerProps {
  question: BankQuestionRow | null;
  canEdit?: boolean;
  onClose: () => void;
  onOpenWorkflow?: (assetId: string) => void;
  onOpenShare?: (assetId: string) => void;
  onEdit?: (question: BankQuestionRow) => void;
  onDelete?: (question: BankQuestionRow) => void;
  onScanDuplicates?: (prompt: string, courseId?: string) => void;
}

export const QuestionDetailDrawer: React.FC<QuestionDetailDrawerProps> = ({
  question,
  canEdit = false,
  onClose,
  onOpenWorkflow,
  onOpenShare,
  onEdit,
  onDelete,
  onScanDuplicates,
}) => {
  useEffect(() => {
    if (!question) return undefined;
    lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('keydown', onKey);
    };
  }, [question, onClose]);

  if (!question) return null;

  const opts = Array.isArray(question.options) ? question.options : [];
  const correctIds = new Set<string>(
    Array.isArray(question.answer_key?.correct_option_ids)
      ? question.answer_key.correct_option_ids.map(String)
      : opts.filter((o) => o.is_correct).map((o) => o.id)
  );
  const correctCount = opts.filter((o) => Boolean(o.is_correct) || correctIds.has(o.id)).length;
  const calEval = evaluateQuestionCalibration({
    difficulty: question.difficulty,
    responseCount: question.response_count,
    correctCount: question.correct_count,
    actualDifficulty: question.actual_difficulty,
  });
  const locationParts = [
    question.topic_title || '',
    question.chapter_title || '',
    question.lesson_title || '',
  ].filter(Boolean);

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
          <div className="em-drawer__head-top">
            <div className="em-drawer__title-row">
              <h3 className="em-drawer__title">Chi tiết câu hỏi</h3>
              <Badge kind="bankScope" value={question.bank_scope || 'TEACHING_BANK'} />
            </div>
            <button
              type="button"
              className="t-icon-btn t-modal__close t-icon-action--danger"
              onClick={onClose}
              aria-label="Đóng chi tiết câu hỏi"
            >
              <IconX size={18} />
            </button>
          </div>

          {locationParts.length > 0 && (
            <div className="em-drawer__location">
              {locationParts.map((part, idx) => (
                <React.Fragment key={`${part}-${idx}`}>
                  {idx > 0 && <span className="em-drawer__location-sep" aria-hidden="true">›</span>}
                  <span>{part}</span>
                </React.Fragment>
              ))}
            </div>
          )}
        </div>

        <div className="em-drawer__body">
          {/* Nội dung câu hỏi */}
          <div>
            <div className="em-detail-sec-head">
              <span className="em-detail-sec-title">Nội dung câu hỏi</span>
              <div className="em-drawer__tags">
                <Badge kind="assetWorkflow" value={question.workflow_status || 'DRAFT'} />
                <span className="em-qbadge em-qbadge--type">
                  {label('questionType', question.question_type)}
                </span>
                <span
                  className="em-qbadge em-qbadge--diff"
                  data-level={question.difficulty || 'MEDIUM'}
                  title="Nhãn độ khó ban đầu của câu hỏi"
                >
                  {label('difficulty', question.difficulty || 'MEDIUM')}
                </span>
                <span className="em-qbadge em-qbadge--points tabular-nums">
                  {question.points} điểm
                </span>
                <span className="em-qbadge em-qbadge--version tabular-nums">
                  v{question.current_version || 1}
                </span>
              </div>
            </div>
            <div className="em-detail-prompt-box">
              {question.question_type === 'QUESTION_GROUP' && question.group_title && (
                <div style={{ fontWeight: 700, marginBottom: 4, color: 'var(--brand-ink)' }}>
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
                <div className="em-detail-sec-head">
                  <span className="em-detail-sec-title">
                    Các phương án đáp án ({opts.length})
                  </span>
                  <span className="em-detail-sec-meta tabular-nums">
                    {correctCount} đáp án đúng
                  </span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {opts.map((opt, idx) => {
                    const isCorr = Boolean(opt.is_correct) || correctIds.has(opt.id);
                    return (
                      <div key={opt.id || idx} className={`em-option-box ${isCorr ? 'is-correct' : ''}`}>
                        <span className="em-option-letter tabular-nums">
                          {String.fromCharCode(65 + idx)}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="em-option-text">
                            <MathText text={opt.text} />
                          </div>
                          {opt.media_url && <QuestionMediaPreview url={opt.media_url} mediaType={opt.media_type} compact />}
                          {opt.feedback && (
                            <div className="t-small t-muted" style={{ marginTop: 4 }}>
                              {opt.feedback}
                            </div>
                          )}
                        </div>
                        {isCorr && (
                          <span className="em-option-check" aria-label="Đáp án đúng" title="Đáp án đúng">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          </span>
                        )}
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
            <div className="m-semantic-notice" data-tone="info" style={{ padding: '8px 12px', fontSize: 13 }}>
              <strong>Giải thích đáp án:</strong>
              <div style={{ marginTop: 4, maxWidth: '72ch' }}>
                <MathText text={question.explanation} />
              </div>
            </div>
          )}

          {/* Định cỡ câu hỏi — chỉ hiển thị số lượt làm, tỷ lệ đúng và đánh giá; không chuyển lại nhãn độ khó ban đầu */}
          <div
            style={{
              padding: 12,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 12.5 }}>Định cỡ câu hỏi</strong>
              <span className="em-qbadge em-qbadge--cal" data-tone={calEval.tone}>
                {calEval.shortAssessment}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <div style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <div className="t-small t-muted">Số lượt làm</div>
                <strong className="tabular-nums" style={{ fontSize: 16 }}>{calEval.responseCount}</strong>
              </div>
              <div style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <div className="t-small t-muted">Tỷ lệ đúng</div>
                <strong className="tabular-nums" style={{ fontSize: 16 }}>
                  {calEval.correctRatePct !== null ? `${calEval.correctRatePct}%` : '—'}
                </strong>
              </div>
            </div>
            <div
              className="m-semantic-notice"
              data-tone={calEval.tone === 'neutral' ? undefined : calEval.tone}
              style={{ padding: '8px 12px', fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 4 }}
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
                Cập nhật định cỡ: {fmtDateTime(question.last_calibrated_at)}
              </div>
            )}
          </div>

          {/* Thông tin sử dụng & ngày tạo / cập nhật */}
          <div className="t-small t-muted tabular-nums" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
            <span>Số lần ra đề: <strong>{Number(question.usage_count || 0)}</strong></span>
            {question.created_at && <span>Ngày tạo: {fmtDateTime(question.created_at)}</span>}
            {question.updated_at && <span>Cập nhật: {fmtDateTime(question.updated_at)}</span>}
          </div>
        </div>

        <div className="em-drawer__foot">
          <div className="em-drawer__foot-group">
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
          </div>

          <div className="em-drawer__foot-group">
            {canEdit && onDelete && (
              <Btn small variant="danger" onClick={() => onDelete(question)}>
                Xóa
              </Btn>
            )}
            {canEdit && onEdit && (
              <Btn small variant="secondary" onClick={() => onEdit(question)}>
                Sửa
              </Btn>
            )}
            {question.asset_id && onOpenWorkflow && (
              <Btn
                small
                variant="primary"
                title="Quy trình phê duyệt & Phiên bản"
                onClick={() => onOpenWorkflow(question.asset_id!)}
              >
                Phê duyệt
              </Btn>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
