/**
 * Ngăn kéo trượt phải xem nhanh chi tiết Câu hỏi, Đáp án, Lời giải & Thống kê định cỡ (Item Analysis)
 * Không cần rời khỏi danh sách bảng giống EduMate.
 */
import React, { useEffect } from 'react';
import type { BankQuestionRow } from '../api';
import { MathText } from './LatexSupport';
import { Badge, Btn, fmtDateTime, label } from '../ui';

interface QuestionDetailDrawerProps {
  question: BankQuestionRow | null;
  canEdit?: boolean;
  onClose: () => void;
  onOpenWorkflow?: (assetId: string) => void;
  onOpenShare?: (assetId: string) => void;
  onEdit?: (question: BankQuestionRow) => void;
  onScanDuplicates?: (prompt: string, courseId?: string) => void;
}

export const QuestionDetailDrawer: React.FC<QuestionDetailDrawerProps> = ({
  question,
  canEdit = false,
  onClose,
  onOpenWorkflow,
  onOpenShare,
  onEdit,
  onScanDuplicates,
}) => {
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
  const respCount = Number(question.response_count || 0);
  const correctCount = Number(question.correct_count || 0);
  const actualDiffPct =
    question.actual_difficulty !== null && question.actual_difficulty !== undefined
      ? Math.round(Number(question.actual_difficulty) * 1000) / 10
      : respCount > 0
        ? Math.round((correctCount / respCount) * 1000) / 10
        : null;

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
            <span className="em-diff-dot" data-level={question.difficulty || 'MEDIUM'}>
              {label('difficulty', question.difficulty || 'MEDIUM')}
            </span>
            <span className="edu-code tabular-nums">{question.points} điểm</span>
            {question.clo_code && <span className="edu-code">{question.clo_code}</span>}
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
              <MathText text={question.prompt} />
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

          {(question.question_type === 'FILL_BLANK' || question.question_type === 'SHORT_ANSWER') && (
            <div>
              <div className="t-small t-muted" style={{ fontWeight: 700, marginBottom: 8 }}>
                Đáp án / Từ khóa chấm điểm
              </div>
              <div className="em-option-box is-correct">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {Array.isArray(question.answer_key?.accepted_texts) && question.answer_key.accepted_texts.length > 0 && (
                    <div>Chấp nhận: <strong>{question.answer_key.accepted_texts.join(' | ')}</strong></div>
                  )}
                  {Array.isArray(question.answer_key?.keywords) && question.answer_key.keywords.length > 0 && (
                    <div>Từ khóa: <strong>{question.answer_key.keywords.join(', ')}</strong></div>
                  )}
                  {question.answer_key?.sample_answer && (
                    <div>Đáp án mẫu: <MathText text={String(question.answer_key.sample_answer)} /></div>
                  )}
                  {!question.answer_key?.accepted_texts?.length &&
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

          {/* Thống kê định cỡ & Item Analysis (EduMate Psychometrics) */}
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Thống kê sử dụng &amp; Định cỡ câu hỏi</strong>
              <span className="edu-code">
                {respCount > 0 ? 'Đã định cỡ thực tế' : 'Chưa có dữ liệu thi'}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <div className="t-small t-muted">Số lần ra đề</div>
                <strong className="tabular-nums" style={{ fontSize: 18 }}>{Number(question.usage_count || 0)}</strong>
              </div>
              <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <div className="t-small t-muted">Lượt làm bài</div>
                <strong className="tabular-nums" style={{ fontSize: 18 }}>{respCount}</strong>
              </div>
              <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <div className="t-small t-muted">Tỷ lệ làm đúng</div>
                <strong className="tabular-nums" style={{ fontSize: 18 }}>
                  {actualDiffPct !== null ? `${actualDiffPct}%` : '—'}
                </strong>
              </div>
            </div>
            {question.last_calibrated_at && (
              <div className="t-small t-muted tabular-nums">
                Cập nhật định cỡ gần nhất: {fmtDateTime(question.last_calibrated_at)}
              </div>
            )}
          </div>

          {/* Vị trí cây nội dung */}
          <div className="t-small t-muted" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div>
              <strong>Vị trí:</strong> {question.course_code} — {question.course_title}
              {question.topic_title ? ` › ${question.topic_title}` : ''}
              {question.chapter_title ? ` › ${question.chapter_title}` : ''}
              {question.lesson_title ? ` › ${question.lesson_title}` : ''}
            </div>
            <div className="tabular-nums">Cập nhật: {fmtDateTime(question.updated_at)}</div>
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
