/**
 * Modal căn giữa xem chi tiết Bài tập mẫu trong Ngân hàng Bài tập:
 * - Hiển thị đầy đủ thông tin cấu hình bài tập (hình thức nộp, điểm tối đa, hạn nộp, số lần nộp, CLO, rubric, hướng dẫn).
 * - Hiển thị đầy đủ danh sách câu hỏi đính kèm trong bài tập kèm phương án đáp án và giải thích (nếu có).
 */
import React, { useEffect, useMemo } from 'react';
import { masterApi, type AssignmentBankItem, type BankQuestionRow } from '../api';
import { extractBankQuestionAttachments } from './BankQuestionPicker';
import { IconX } from './Icons';
import { MathText } from './LatexSupport';
import { MatchingConnectBoard } from './MatchingConnectBoard';
import { QuestionMediaPreview } from './QuestionMediaControl';
import { StudentQuestionMediaList } from './StudentQuestionInputs';
import { Badge, Btn, Loading, fmtDateTime, label, lockBodyScroll, safeHref, unlockBodyScroll, useAsync } from '../ui';

interface AssignmentDetailModalProps {
  assignment: AssignmentBankItem | null;
  canEdit?: boolean;
  onClose: () => void;
  onOpenWorkflow?: (assetId: string) => void;
  onOpenShare?: (assetId: string) => void;
  onEdit?: (assignment: AssignmentBankItem) => void;
  onDelete?: (assignment: AssignmentBankItem) => void;
}

export function getAssignmentQuestionCount(a: AssignmentBankItem): number {
  if (typeof a.question_count === 'number') return a.question_count;
  if (Array.isArray(a.questions)) return a.questions.length;
  return extractBankQuestionAttachments(a.attachments).length;
}

const AssignmentQuestionItemCard: React.FC<{ q: BankQuestionRow; index: number }> = ({ q, index }) => {
  const opts = Array.isArray(q.options) ? q.options : [];
  const correctIds = new Set<string>(
    Array.isArray(q.answer_key?.correct_option_ids)
      ? q.answer_key.correct_option_ids.map(String)
      : opts.filter((o) => o.is_correct).map((o) => o.id)
  );
  const correctCount = opts.filter((o) => Boolean(o.is_correct) || correctIds.has(o.id)).length;

  return (
    <div className="em-assign-qitem">
      <div className="em-assign-qitem__head">
        <strong className="em-assign-qitem__num tabular-nums">Câu {index + 1}</strong>
        <div className="em-drawer__tags">
          <span className="em-qbadge em-qbadge--type">{label('questionType', q.question_type)}</span>
          {q.difficulty && (
            <span className="em-qbadge em-qbadge--diff" data-level={q.difficulty}>
              {label('difficulty', q.difficulty)}
            </span>
          )}
          <span className="em-qbadge em-qbadge--points tabular-nums">{q.points} điểm</span>
        </div>
      </div>

      <div className="em-assign-qitem__prompt">
        {q.question_type === 'QUESTION_GROUP' && q.group_title && (
          <div style={{ fontWeight: 700, marginBottom: 4, color: 'var(--brand-ink)' }}>{q.group_title}</div>
        )}
        <MathText
          text={
            q.question_type === 'FILL_BLANK'
              ? q.prompt.replace(/\[([^\]]+)\]/g, ' [ ___ ] ')
              : q.prompt
          }
        />
        <StudentQuestionMediaList q={q} compact style={{ marginTop: 8 }} />
      </div>

      {(q.question_type === 'SINGLE_CHOICE' ||
        q.question_type === 'MULTIPLE_CHOICE' ||
        q.question_type === 'TRUE_FALSE') &&
        opts.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {correctCount > 0 && (
              <div className="em-detail-sec-meta tabular-nums" style={{ textAlign: 'right' }}>
                {correctCount} đáp án đúng
              </div>
            )}
            {opts.map((opt, idx) => {
              const isCorr = Boolean(opt.is_correct) || correctIds.has(opt.id);
              return (
                <div key={opt.id || idx} className={`em-option-box ${isCorr ? 'is-correct' : ''}`}>
                  <span className="em-option-letter tabular-nums">{String.fromCharCode(65 + idx)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="em-option-text">
                      <MathText text={opt.text} />
                    </div>
                    {opt.media_url && <QuestionMediaPreview url={opt.media_url} mediaType={opt.media_type} compact />}
                  </div>
                  {isCorr && (
                    <span className="em-option-check" aria-label="Đáp án đúng" title="Đáp án đúng">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

      {q.question_type === 'ORDERING' && (
        <div className="em-option-box is-correct" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
          {Array.isArray(q.answer_key?.ordering_items) && (
            <div className="qd-chip-row">
              {q.answer_key.ordering_items.map((tok, idx) => (
                <span key={`${tok}-${idx}`} className="qd-order-chip">
                  {tok}
                </span>
              ))}
            </div>
          )}
          <div>
            <strong>Câu đúng:</strong>{' '}
            <span style={{ color: 'var(--status-success)', fontWeight: 700 }}>
              {q.answer_key?.correct_sentence || '—'}
            </span>
          </div>
        </div>
      )}

      {q.question_type === 'MATCHING' && Array.isArray(q.answer_key?.left_items) && (
        <MatchingConnectBoard
          leftItems={q.answer_key.left_items || []}
          rightItems={q.answer_key.right_items || []}
          pairs={q.answer_key.correct_pairs || []}
          readonly
          showSummary
        />
      )}

      {q.question_type === 'QUESTION_GROUP' && Array.isArray(q.child_questions) && q.child_questions.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {q.child_questions.map((cq, idx) => (
            <div key={cq.id || idx} className="em-assign-qitem__child">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                <strong>
                  Câu con #{idx + 1} · {label('questionType', cq.question_type)}
                </strong>
                <span className="t-small t-muted tabular-nums">{cq.points ?? 1} điểm</span>
              </div>
              <MathText text={cq.prompt || ''} />
            </div>
          ))}
        </div>
      )}

      {(q.question_type === 'FILL_BLANK' || q.question_type === 'SHORT_ANSWER') && (
        <div className="em-option-box is-correct">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {Array.isArray(q.answer_key?.blanks) && q.answer_key.blanks.length > 0 ? (
              q.answer_key.blanks.map((b) => (
                <div key={b.index}>
                  <strong className="tabular-nums">Ô #{b.index}:</strong>{' '}
                  <strong>{(b.acceptable_answers || []).join(' | ')}</strong>
                </div>
              ))
            ) : (
              Array.isArray(q.answer_key?.accepted_texts) &&
              q.answer_key.accepted_texts.length > 0 && (
                <div>
                  Chấp nhận: <strong>{q.answer_key.accepted_texts.join(' | ')}</strong>
                </div>
              )
            )}
            {Array.isArray(q.answer_key?.keywords) && q.answer_key.keywords.length > 0 && (
              <div>
                Từ khóa: <strong>{q.answer_key.keywords.join(', ')}</strong>
              </div>
            )}
            {q.answer_key?.sample_answer && (
              <div>
                Đáp án mẫu: <MathText text={String(q.answer_key.sample_answer)} />
              </div>
            )}
            {!q.answer_key?.blanks?.length &&
              !q.answer_key?.accepted_texts?.length &&
              !q.answer_key?.keywords?.length &&
              !q.answer_key?.sample_answer && (
                <span className="t-small t-muted">Giảng viên chấm tự luận trực tiếp.</span>
              )}
          </div>
        </div>
      )}

      {q.explanation && (
        <div className="m-semantic-notice" data-tone="info" style={{ padding: '8px 12px', fontSize: 12.5 }}>
          <strong>Giải thích:</strong> <MathText text={q.explanation} />
        </div>
      )}
    </div>
  );
};

export const AssignmentDetailModal: React.FC<AssignmentDetailModalProps> = ({
  assignment,
  canEdit = false,
  onClose,
  onOpenWorkflow,
  onOpenShare,
  onEdit,
  onDelete,
}) => {
  const detailReq = useAsync(
    () => (assignment ? masterApi.getAssignmentBankItem(assignment.id) : Promise.resolve(null)),
    [assignment?.id]
  );

  useEffect(() => {
    if (!assignment) return undefined;
    lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('keydown', onKey);
    };
  }, [assignment, onClose]);

  const detail = detailReq.data || assignment;

  const fallbackQuestions = useMemo<BankQuestionRow[]>(() => {
    if (!detail) return [];
    if (Array.isArray(detail.questions)) return detail.questions;
    return extractBankQuestionAttachments(detail.attachments).map((att) => ({
      id: att.bank_question_id,
      course_id: detail.course_id,
      course_code: detail.course_code || '',
      course_title: detail.course_title || '',
      topic_id: detail.topic_id,
      topic_title: detail.topic_title || '',
      chapter_id: detail.chapter_id,
      chapter_title: detail.chapter_title || '',
      lesson_id: detail.lesson_id,
      lesson_title: detail.lesson_title || '',
      subject: '',
      question_type: att.question_type,
      prompt: att.prompt,
      options: att.options.map((o) => ({ id: o.id, text: o.text })),
      answer_key: att.sample_answer ? { sample_answer: att.sample_answer } : {},
      points: att.points,
      explanation: '',
      difficulty: 'MEDIUM',
      tags: [],
      updated_at: detail.updated_at,
    }));
  }, [detail]);

  const otherAttachments = useMemo(() => {
    if (!detail || !Array.isArray(detail.attachments)) return [];
    return detail.attachments.filter(
      (att) =>
        att &&
        typeof att === 'object' &&
        att.kind !== 'BANK_QUESTION' &&
        att.kind !== 'INLINE_ESSAY' &&
        !('bank_question_id' in att) &&
        !('prompt' in att)
    );
  }, [detail]);

  if (!assignment || !detail) return null;

  const questions = Array.isArray(detailReq.data?.questions) ? detailReq.data.questions : fallbackQuestions;
  const questionCount = questions.length;
  const locationParts = [detail.topic_title || '', detail.chapter_title || '', detail.lesson_title || ''].filter(Boolean);
  const dueText = detail.due_at
    ? fmtDateTime(detail.due_at)
    : detail.relative_due_days != null
      ? `+${detail.relative_due_days} ngày sau buổi học`
      : 'Không giới hạn';

  return (
    <div
      className="em-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Chi tiết bài tập: ${detail.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="em-drawer">
        <div className="em-drawer__head">
          <div className="em-drawer__head-top">
            <div className="em-drawer__title-row">
              <h3 className="em-drawer__title">{detail.title}</h3>
              <Badge kind="bankScope" value={detail.bank_scope || 'TEACHING_BANK'} />
            </div>
            <button
              type="button"
              className="t-icon-btn t-modal__close t-icon-action--danger"
              onClick={onClose}
              aria-label="Đóng chi tiết bài tập"
            >
              <IconX size={18} />
            </button>
          </div>

          {locationParts.length > 0 && (
            <div className="em-drawer__location">
              {locationParts.map((part, idx) => (
                <React.Fragment key={`${part}-${idx}`}>
                  {idx > 0 && (
                    <span className="em-drawer__location-sep" aria-hidden="true">
                      ›
                    </span>
                  )}
                  <span>{part}</span>
                </React.Fragment>
              ))}
            </div>
          )}
        </div>

        <div className="em-drawer__body">
          {/* Thông tin tổng quan bài tập */}
          <div>
            <div className="em-detail-sec-head">
              <span className="em-detail-sec-title">Thông tin bài tập</span>
              <div className="em-drawer__tags">
                <Badge kind="assetWorkflow" value={detail.workflow_status || 'OFFICIAL'} />
                <span className="em-qbadge em-qbadge--type">{label('submissionType', detail.submission_type)}</span>
                <span className="em-qbadge em-qbadge--points tabular-nums">{detail.max_score} điểm</span>
                <span className="em-qbadge em-qbadge--version tabular-nums">{questionCount} câu</span>
                <span className="em-qbadge em-qbadge--version tabular-nums">v{detail.current_version || 1}</span>
              </div>
            </div>

            <div className="em-assign-meta-grid">
              <div className="em-assign-meta-item">
                <span className="em-assign-meta-label">Hình thức nộp</span>
                <span className="em-assign-meta-value">{label('submissionType', detail.submission_type)}</span>
              </div>
              <div className="em-assign-meta-item">
                <span className="em-assign-meta-label">Hạn nộp</span>
                <span className="em-assign-meta-value tabular-nums">{dueText}</span>
              </div>
              <div className="em-assign-meta-item">
                <span className="em-assign-meta-label">Tính chất</span>
                <span className="em-assign-meta-value">
                  {detail.is_mandatory === false ? 'Bài tập tự chọn' : 'Bài tập bắt buộc'}
                </span>
              </div>
              <div className="em-assign-meta-item">
                <span className="em-assign-meta-label">Số lần nộp</span>
                <span className="em-assign-meta-value tabular-nums">
                  Tối đa {detail.max_attempts || 1} lần ({detail.allow_resubmit ? 'Cho nộp lại' : 'Không nộp lại'})
                </span>
              </div>
            </div>

            {detail.description && (
              <div className="t-small t-muted" style={{ marginTop: 8 }}>
                <strong>Mô tả:</strong> <MathText text={detail.description} />
              </div>
            )}

            {Array.isArray(detail.outcomes) && detail.outcomes.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 }}>
                <span className="t-small t-muted" style={{ fontWeight: 600 }}>
                  Chuẩn đầu ra:
                </span>
                {detail.outcomes.map((o) => (
                  <span key={o.id} className="em-qbadge em-qbadge--clo" title={o.title || o.name}>
                    {o.code ? `${o.code} - ` : ''}
                    {o.title || o.name}
                  </span>
                ))}
              </div>
            )}

            {Array.isArray(detail.tags) && detail.tags.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 }}>
                <span className="t-small t-muted" style={{ fontWeight: 600 }}>
                  Thẻ:
                </span>
                {detail.tags.map((tag) => (
                  <span key={tag} className="em-qbadge em-qbadge--version">
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Hướng dẫn làm bài */}
          {detail.instructions && (
            <div>
              <div className="em-detail-sec-head">
                <span className="em-detail-sec-title">Hướng dẫn làm bài</span>
              </div>
              <div className="em-detail-prompt-box" style={{ whiteSpace: 'pre-wrap' }}>
                <MathText text={detail.instructions} />
              </div>
            </div>
          )}

          {/* Tiêu chí chấm điểm (Rubric) */}
          {Array.isArray(detail.rubric) && detail.rubric.length > 0 && (
            <div>
              <div className="em-detail-sec-head">
                <span className="em-detail-sec-title">Tiêu chí chấm điểm ({detail.rubric.length})</span>
              </div>
              <div className="t-table-card t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Tiêu chí</th>
                      <th className="num">Điểm tối đa</th>
                      <th>Mô tả</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.rubric.map((r, idx) => (
                      <tr key={idx}>
                        <td>
                          <strong>{r.criterion}</strong>
                        </td>
                        <td className="num tabular-nums">{r.max_points} điểm</td>
                        <td className="t-small t-muted">{r.description || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Nội dung câu hỏi trong bài tập */}
          <div>
            <div className="em-detail-sec-head">
              <span className="em-detail-sec-title">Nội dung câu hỏi trong bài tập ({questionCount})</span>
              {questionCount > 0 && (
                <span className="em-detail-sec-meta tabular-nums">
                  Tổng {questions.reduce((sum, q) => sum + (Number(q.points) || 0), 0)} điểm
                </span>
              )}
            </div>

            {detailReq.loading && questions.length === 0 ? (
              <Loading rows={3} />
            ) : questions.length === 0 ? (
              <div className="em-detail-prompt-box t-small t-muted">
                Bài tập này chưa đính kèm câu hỏi từ Ngân hàng câu hỏi. Học viên thực hiện theo phần hướng dẫn làm bài phía trên.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {questions.map((q, idx) => (
                  <AssignmentQuestionItemCard key={`${q.id}-${idx}`} q={q} index={idx} />
                ))}
              </div>
            )}
          </div>

          {/* Tệp đính kèm khác */}
          {otherAttachments.length > 0 && (
            <div>
              <div className="em-detail-sec-head">
                <span className="em-detail-sec-title">Tài liệu đính kèm ({otherAttachments.length})</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {otherAttachments.map((att, idx) => {
                  const url = typeof att.url === 'string' ? safeHref(att.url) : '';
                  const name = String(att.title || att.name || att.url || `Tệp #${idx + 1}`);
                  return (
                    <div key={idx} className="em-option-box">
                      {url ? (
                        <a href={url} target="_blank" rel="noreferrer" className="t-link">
                          {name}
                        </a>
                      ) : (
                        <span>{name}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Metadata ngày giờ */}
          <div className="t-small t-muted tabular-nums" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
            {detail.links_count != null && (
              <span>
                Liên kết bài học: <strong>{detail.links_count}</strong>
              </span>
            )}
            {detail.updated_at && <span>Cập nhật: {fmtDateTime(detail.updated_at)}</span>}
          </div>
        </div>

        <div className="em-drawer__foot">
          <div className="em-drawer__foot-group">
            {detail.asset_id && onOpenShare && (
              <Btn small variant="ghost" onClick={() => onOpenShare(detail.asset_id!)}>
                Liên kết &amp; Chia sẻ
              </Btn>
            )}
          </div>

          <div className="em-drawer__foot-group">
            {canEdit && onDelete && (
              <Btn small variant="danger" onClick={() => onDelete(detail)}>
                Xóa
              </Btn>
            )}
            {canEdit && onEdit && (
              <Btn small variant="secondary" onClick={() => onEdit(detail)}>
                Sửa
              </Btn>
            )}
            {detail.asset_id && onOpenWorkflow && (
              <Btn
                small
                variant="primary"
                title="Quy trình phê duyệt & Phiên bản"
                onClick={() => onOpenWorkflow(detail.asset_id!)}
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
