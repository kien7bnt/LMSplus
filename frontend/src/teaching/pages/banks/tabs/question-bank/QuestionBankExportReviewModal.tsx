/**
 * Hộp thoại Xuất / In rà soát câu hỏi ngân hàng theo định dạng chuẩn Đề cương / Khảo thí
 * Hỗ trợ bật/tắt đáp án đúng, giải thích, thông tin chương/độ khó, xem trước & In PDF / Tải JSON.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { BankQuestionRow, BankScope, masterApi, saveBlob } from '../../../../api';
import { MathText } from '../../../../components/LatexSupport';
import { Badge, Btn, EmptyState, Loading, Modal, errMsg, label, useAsync, useToast, UiSelect } from '../../../../ui';

interface QuestionBankExportReviewModalProps {
  open: boolean;
  bankScope: BankScope;
  courseId?: string;
  topicId?: string;
  chapterId?: string;
  lessonId?: string;
  questionTypeFilter?: string;
  difficultyFilter?: string;
  workflowFilter?: string;
  searchQuery?: string;
  selectedQuestions?: BankQuestionRow[];
  scopeTitle?: string;
  onClose: () => void;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const QuestionBankExportReviewModal: React.FC<QuestionBankExportReviewModalProps> = ({
  open,
  bankScope,
  courseId,
  topicId,
  chapterId,
  lessonId,
  questionTypeFilter,
  difficultyFilter,
  workflowFilter,
  searchQuery,
  selectedQuestions = [],
  scopeTitle,
  onClose,
}) => {
  const toast = useToast();
  const [exportScope, setExportScope] = useState<'selected' | 'filtered'>(
    selectedQuestions.length > 0 ? 'selected' : 'filtered'
  );
  const [showAnswers, setShowAnswers] = useState(true);
  const [showMeta, setShowMeta] = useState(true);
  const [groupBy, setGroupBy] = useState<'chapter' | 'type'>('chapter');

  useEffect(() => {
    if (open) {
      setExportScope(selectedQuestions.length > 0 ? 'selected' : 'filtered');
    }
  }, [open, selectedQuestions.length]);

  const listReq = useAsync(
    () =>
      open
        ? masterApi.listQuestionBank({
            bank_scope: bankScope,
            course_id: courseId || undefined,
            topic_id: topicId || undefined,
            chapter_id: chapterId || undefined,
            lesson_id: lessonId || undefined,
            question_type: questionTypeFilter || undefined,
            difficulty: difficultyFilter || undefined,
            workflow_status: (workflowFilter as any) || undefined,
            q: searchQuery || undefined,
            page: 1,
            page_size: 200,
          })
        : Promise.resolve(null),
    [open, bankScope, courseId, topicId, chapterId, lessonId, questionTypeFilter, difficultyFilter, workflowFilter, searchQuery]
  );

  const items: BankQuestionRow[] = useMemo(() => {
    const fetched = listReq.data?.items || [];
    if (exportScope === 'selected' && selectedQuestions.length > 0) {
      const idSet = new Set(selectedQuestions.map((q) => q.id));
      const matched = fetched.filter((q) => idSet.has(q.id));
      return matched.length > 0 ? matched : selectedQuestions;
    }
    return fetched;
  }, [listReq.data, exportScope, selectedQuestions]);

  const groupedSections = useMemo(() => {
    const groups = new Map<string, BankQuestionRow[]>();
    for (const item of items) {
      const key =
        groupBy === 'chapter'
          ? item.chapter_title || item.topic_title || 'Nội dung chung môn học'
          : label('questionType', item.question_type);
      const arr = groups.get(key) || [];
      arr.push(item);
      groups.set(key, arr);
    }
    return [...groups.entries()];
  }, [items, groupBy]);

  const handleDownloadJson = () => {
    try {
      const payload = {
        exported_at: new Date().toISOString(),
        bank_scope: bankScope,
        scope_title: scopeTitle || 'Tất cả môn học',
        total: items.length,
        items,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      saveBlob({
        blob,
        filename: `ra-soat-cau-hoi-${bankScope.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`,
      });
      toast({ title: `Đã xuất ${items.length} câu hỏi ra tệp JSON`, tone: 'success' });
    } catch (e) {
      toast({ title: 'Xuất JSON thất bại', detail: errMsg(e), tone: 'error' });
    }
  };

  const handlePrintPdf = () => {
    if (items.length === 0) return;
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) {
      toast({ title: 'Trình duyệt đang chặn cửa sổ mở in', detail: 'Vui lòng cho phép popup cho trang này rồi thử lại.', tone: 'error' });
      return;
    }

    const vaultTitle = bankScope === 'EXAM_BANK' ? 'KHO KHẢO THÍ' : 'KHO GIẢNG DẠY';
    let qCounter = 0;
    const sectionsHtml = groupedSections
      .map(([secName, list]) => {
        const rowsHtml = list
          .map((q) => {
            qCounter += 1;
            const opts = Array.isArray(q.options) ? q.options : [];
            const correctIds = new Set<string>(
              Array.isArray(q.answer_key?.correct_option_ids)
                ? q.answer_key.correct_option_ids.map(String)
                : opts.filter((o) => o.is_correct).map((o) => o.id)
            );
            const metaParts = showMeta
              ? [
                  label('assetWorkflow', q.workflow_status || 'DRAFT'),
                  label('questionType', q.question_type),
                  label('difficulty', q.difficulty || 'MEDIUM'),
                  `${q.points}đ`,
                ].join(' · ')
              : '';

            const optsHtml =
              opts.length > 0
                ? `<div class="opts">${opts
                    .map((o, i) => {
                      const letter = String.fromCharCode(65 + i);
                      const isCorrect = showAnswers && (Boolean(o.is_correct) || correctIds.has(o.id));
                      return `<div class="opt ${isCorrect ? 'opt-correct' : ''}"><strong>${letter}.</strong> ${escapeHtml(o.text)}${
                        isCorrect ? ' <span class="tick">✓ Đáp án đúng</span>' : ''
                      }</div>`;
                    })
                    .join('')}</div>`
                : q.question_type === 'ORDERING' && showAnswers && q.answer_key?.correct_sentence
                  ? `<div class="expl"><strong>Câu đúng:</strong> ${escapeHtml(q.answer_key.correct_sentence)}</div>`
                  : q.question_type === 'MATCHING' && showAnswers && Array.isArray(q.answer_key?.correct_pairs)
                    ? `<div class="expl"><strong>Số cặp ghép:</strong> ${q.answer_key.correct_pairs.length} cặp</div>`
                    : q.question_type === 'QUESTION_GROUP' && Array.isArray(q.child_questions)
                      ? `<div class="opts">${q.child_questions.map((cq, ci) => `<div class="opt"><strong>Câu con ${ci + 1}:</strong> ${escapeHtml(cq.prompt)}</div>`).join('')}</div>`
                      : '';

            const explHtml =
              showAnswers && q.explanation
                ? `<div class="expl"><strong>Giải thích:</strong> ${escapeHtml(q.explanation)}</div>`
                : '';

            return `<article class="qcard">
              <div class="qhead">
                <strong>Câu ${qCounter}</strong>
                ${q.asset_code ? `<span class="code">${escapeHtml(q.asset_code)}</span>` : ''}
                ${metaParts ? `<span class="meta">[${escapeHtml(metaParts)}]</span>` : ''}
              </div>
              <div class="stem">${escapeHtml(q.prompt)}</div>
              ${optsHtml}
              ${explHtml}
            </article>`;
          })
          .join('');
        return `<section class="sec"><h2>${escapeHtml(secName)} (${list.length} câu)</h2>${rowsHtml}</section>`;
      })
      .join('');

    const rootStyle = getComputedStyle(document.documentElement);
    const tk = (name: string, fallback: string) => rootStyle.getPropertyValue(name).trim() || fallback;
    const cText = tk('--text-primary', 'CanvasText');
    const cBrand = tk('--brand-ink', 'Highlight');
    const cSub = tk('--text-secondary', 'GrayText');
    const cBgSub = tk('--bg-surface-subtle', 'Canvas');
    const cBgHover = tk('--bg-surface-hover', 'Canvas');
    const cBdrStrong = tk('--border-strong', 'GrayText');
    const cSuccess = tk('--status-success', 'CanvasText');

    win.document.open();
    win.document.write(`<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<title>Phiếu rà soát câu hỏi — ${escapeHtml(scopeTitle || vaultTitle)}</title>
<style>
  body { font-family: 'Inter', 'Segoe UI', sans-serif; color: ${cText}; margin: 28px 36px; line-height: 1.55; }
  header { border-bottom: 2px solid ${cBrand}; padding-bottom: 12px; margin-bottom: 20px; }
  h1 { margin: 0 0 4px; font-size: 18px; color: ${cBrand}; }
  .sub { font-size: 13px; color: ${cSub}; }
  h2 { font-size: 14px; background: ${cBgHover}; padding: 6px 10px; border-radius: 6px; margin: 18px 0 10px; }
  .qcard { border: 1px solid ${cBdrStrong}; border-radius: 8px; padding: 10px 14px; margin-bottom: 10px; page-break-inside: avoid; }
  .qhead { font-size: 12px; color: ${cSub}; margin-bottom: 6px; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .code { font-family: 'Inter', 'Segoe UI', sans-serif; background: ${cBgHover}; padding: 1px 6px; border-radius: 4px; color: ${cText}; }
  .stem { font-size: 14px; font-weight: 500; margin-bottom: 6px; white-space: pre-wrap; }
  .opts { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; margin-top: 6px; font-size: 13px; }
  .opt-correct { color: ${cSuccess}; font-weight: 600; }
  .tick { font-size: 11px; }
  .expl { margin-top: 6px; font-size: 12px; color: ${cSub}; background: ${cBgSub}; padding: 6px 8px; border-radius: 6px; }
  @media print { body { margin: 14px 18px; } }
</style>
</head>
<body>
  <header>
    <h1>PHIẾU XUẤT / IN RÀ SOÁT NGÂN HÀNG CÂU HỎI</h1>
    <div class="sub">${escapeHtml(vaultTitle)} · Phạm vi: <strong>${escapeHtml(scopeTitle || 'Tất cả môn học')}</strong> · Tổng cộng: <strong>${items.length} câu</strong></div>
  </header>
  ${sectionsHtml}
</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => {
      win.print();
    }, 250);
  };

  if (!open) return null;

  return (
    <Modal
      onClose={onClose}
      width={920}
      titleBadge={<Badge kind="bankScope" value={bankScope} />}
      title={`Xuất / In rà soát câu hỏi · ${scopeTitle || (bankScope === 'EXAM_BANK' ? 'Kho khảo thí' : 'Kho giảng dạy')}`}
      footer={
        <div className="t-actions" style={{ justifyContent: 'space-between', width: '100%', flexWrap: 'wrap' }}>
          <Btn variant="ghost" onClick={onClose}>Đóng</Btn>
          <div className="t-actions">
            <Btn variant="secondary" disabled={items.length === 0} onClick={handleDownloadJson}>
              Tải tệp JSON ({items.length})
            </Btn>
            <Btn variant="primary" disabled={items.length === 0} onClick={handlePrintPdf}>
              In / Lưu PDF rà soát
            </Btn>
          </div>
        </div>
      }
    >
      <div className="t-stack">
        <div className="em-export-toolbar">
          {selectedQuestions.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Btn
                small
                variant={exportScope === 'selected' ? 'primary' : 'secondary'}
                onClick={() => setExportScope('selected')}
              >
                Câu đã chọn ({selectedQuestions.length})
              </Btn>
              <Btn
                small
                variant={exportScope === 'filtered' ? 'primary' : 'secondary'}
                onClick={() => setExportScope('filtered')}
              >
                Toàn bộ kết quả lọc ({listReq.data?.items?.length || 0})
              </Btn>
            </div>
          )}

          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="em-check-label">
              <input type="checkbox" checked={showAnswers} onChange={(e) => setShowAnswers(e.target.checked)} />
              <span>Hiện đáp án đúng &amp; giải thích</span>
            </label>
            <label className="em-check-label">
              <input type="checkbox" checked={showMeta} onChange={(e) => setShowMeta(e.target.checked)} />
              <span>Hiện mức độ / điểm / trạng thái</span>
            </label>
            <UiSelect
              className="t-input"
              aria-label="Nhóm câu hỏi khi rà soát"
              style={{ minHeight: 36, width: 'auto' }}
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as 'chapter' | 'type')}
            >
              <option value="chapter">Nhóm theo Chương / Đề cương</option>
              <option value="type">Nhóm theo Loại câu hỏi</option>
            </UiSelect>
          </div>
        </div>

        {listReq.loading && <Loading rows={4} />}
        {!listReq.loading && items.length === 0 && (
          <EmptyState title="Không có câu hỏi nào để xuất" text="Hãy kiểm tra lại bộ lọc hiện tại trước khi xuất bản rà soát." />
        )}

        {!listReq.loading && items.length > 0 && (
          <div className="em-export-preview">
            {groupedSections.map(([secName, list]) => (
              <div key={secName} className="t-stack" style={{ gap: 8 }}>
                <div className="em-export-sec-head">
                  <strong>{secName}</strong>
                  <span className="t-small t-muted tabular-nums">{list.length} câu</span>
                </div>
                {list.slice(0, 40).map((item, idx) => {
                  const opts = Array.isArray(item.options) ? item.options : [];
                  const correctIds = new Set<string>(
                    Array.isArray(item.answer_key?.correct_option_ids)
                      ? item.answer_key.correct_option_ids.map(String)
                      : opts.filter((o) => o.is_correct).map((o) => o.id)
                  );
                  return (
                    <div key={item.id} className="em-export-q">
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 4 }}>
                        <strong className="t-small tabular-nums">Câu {idx + 1}</strong>
                        {item.asset_code && <span className="edu-code tabular-nums">{item.asset_code}</span>}
                        {showMeta && (
                          <>
                            <Badge kind="assetWorkflow" value={item.workflow_status || 'DRAFT'} />
                            <span className="em-diff-dot" data-level={item.difficulty || 'MEDIUM'}>
                              {label('difficulty', item.difficulty || 'MEDIUM')}
                            </span>
                            <span className="t-small t-muted tabular-nums">{item.points}đ</span>
                          </>
                        )}
                      </div>
                      <div className="t-small">
                        <MathText text={item.prompt} />
                      </div>
                      {opts.length > 0 && (
                        <div className="em-export-opts">
                          {opts.map((o, oi) => {
                            const isCorr = showAnswers && (Boolean(o.is_correct) || correctIds.has(o.id));
                            return (
                              <div key={o.id} className={isCorr ? 'em-export-opt is-correct' : 'em-export-opt'}>
                                <strong>{String.fromCharCode(65 + oi)}.</strong> {o.text}
                                {isCorr ? ' ✓' : ''}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {showAnswers && item.explanation && (
                        <div className="t-small t-muted" style={{ marginTop: 4 }}>
                          <em>Giải thích:</em> {item.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}
                {list.length > 40 && (
                  <p className="t-small t-muted">…và {list.length - 40} câu khác (đầy đủ khi nhấn In / Lưu PDF hoặc Tải tệp JSON).</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};
