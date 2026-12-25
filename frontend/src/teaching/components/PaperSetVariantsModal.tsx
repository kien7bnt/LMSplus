/**
 * Hộp thoại Sinh nhiều Mã đề thi (101, 102, 103...) & Mô phỏng Chống trùng đề chuẩn EduMate.
 */
import React, { useState } from 'react';
import {
  ExamPaperSetItem,
  ExamPaperVariantDetail,
  PaperSetOverlapSimulation,
  masterApi,
} from '../api';
import { MathText } from './LatexSupport';
import { Badge, Btn, EmptyState, ErrorState, Field, Loading, Modal, errMsg, label, useAsync, useToast } from '../ui';

interface PaperSetVariantsModalProps {
  paperSet: ExamPaperSetItem | null;
  onClose: () => void;
  onChanged: () => void;
  onOpenWorkflow: (assetId: string) => void;
}

export const PaperSetVariantsModal: React.FC<PaperSetVariantsModalProps> = ({
  paperSet,
  onClose,
  onChanged,
  onOpenWorkflow,
}) => {
  const toast = useToast();
  const [tab, setTab] = useState<'variants' | 'simulate'>('variants');
  const [variantCount, setVariantCount] = useState(4);
  const [codePrefix, setCodePrefix] = useState('10');
  const [questionsPerVariant, setQuestionsPerVariant] = useState<string>('');
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [maxOverlapPct, setMaxOverlapPct] = useState(50);
  const [generating, setGenerating] = useState(false);

  const [selectedVariant, setSelectedVariant] = useState<ExamPaperVariantDetail | null>(null);
  const [loadingVariant, setLoadingVariant] = useState(false);

  const [simStudents, setSimStudents] = useState(12);
  const [simQuestions, setSimQuestions] = useState(
    paperSet ? Math.max(1, Math.floor(paperSet.total_questions * 0.6)) : 5
  );
  const [simMaxOverlapPct, setSimMaxOverlapPct] = useState(50);
  const [simBusy, setSimBusy] = useState(false);
  const [simResult, setSimResult] = useState<PaperSetOverlapSimulation | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const variantsReq = useAsync(
    () => (paperSet ? masterApi.listPaperSetVariants(paperSet.id) : Promise.resolve(null)),
    [paperSet?.id]
  );

  if (!paperSet) return null;

  const isOfficial = paperSet.workflow_status === 'OFFICIAL';
  const variants = variantsReq.data?.items || [];

  const handleGenerate = async () => {
    setGenerating(true);
    setErr(null);
    try {
      const res = await masterApi.generatePaperSetVariants(paperSet.id, {
        variant_count: Number(variantCount) || 4,
        code_prefix: codePrefix.trim() || '10',
        shuffle_questions: shuffleQuestions,
        shuffle_options: shuffleOptions,
        questions_per_variant: questionsPerVariant.trim() ? Number(questionsPerVariant) : undefined,
        max_overlap: maxOverlapPct / 100,
      });
      toast({ tone: 'success', title: `Đã sinh ${res.items.length} mã đề mới` });
      setSelectedVariant(null);
      variantsReq.reload();
      onChanged();
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setGenerating(false);
    }
  };

  const inspectVariant = async (variantId: string) => {
    setLoadingVariant(true);
    setErr(null);
    try {
      const detail = await masterApi.getPaperSetVariant(paperSet.id, variantId);
      setSelectedVariant(detail);
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setLoadingVariant(false);
    }
  };

  const runSimulation = async () => {
    setSimBusy(true);
    setErr(null);
    try {
      const res = await masterApi.simulatePaperSetOverlap(paperSet.id, {
        student_count: Number(simStudents) || 10,
        questions_per_instance: Math.max(1, Math.min(paperSet.total_questions, Number(simQuestions) || 1)),
        max_question_overlap: simMaxOverlapPct / 100,
      });
      setSimResult(res);
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setSimBusy(false);
    }
  };

  return (
    <Modal
      titleBadge={<Badge kind="bankScope" value="EXAM_BANK" />}
      title={`Sinh Mã đề & Mô phỏng chống trùng · ${paperSet.code}`}
      onClose={onClose}
      width={940}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', flexWrap: 'wrap', gap: 8 }}>
          <span className="t-small t-muted tabular-nums">
            Bộ đề nguồn: <strong>{paperSet.total_questions}</strong> câu · <strong>{paperSet.total_points}</strong> điểm
          </span>
          <Btn variant="ghost" onClick={onClose}>
            Đóng
          </Btn>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div className="em-seg-pills">
            <button
              type="button"
              className={`em-seg-pill ${tab === 'variants' ? 'is-active' : ''}`}
              onClick={() => setTab('variants')}
            >
              Sinh nhiều Mã đề ({variants.length})
            </button>
            <button
              type="button"
              className={`em-seg-pill ${tab === 'simulate' ? 'is-active' : ''}`}
              onClick={() => setTab('simulate')}
            >
              Mô phỏng Chống trùng đề
            </button>
          </div>
          <Badge kind="assetWorkflow" value={paperSet.workflow_status} />
        </div>

        {tab === 'variants' && (
          <>
            {!isOfficial && (
              <div className="m-semantic-notice" data-tone="warning" style={{ padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span>
                  Bộ đề đang ở trạng thái <strong>{label('assetWorkflow', paperSet.workflow_status)}</strong>. Chỉ Bộ đề <strong>Chính thức</strong> trong Kho khảo thí mới được sinh mã đề phát hành.
                </span>
                {paperSet.asset_id && (
                  <Btn small variant="primary" onClick={() => onOpenWorkflow(paperSet.asset_id!)}>
                    Mở Quy trình duyệt
                  </Btn>
                )}
              </div>
            )}

            <div className="t-form-grid">
              <Field label="Số lượng mã đề (1–20)">
                <input
                  type="number"
                  className="t-input tabular-nums"
                  min={1}
                  max={20}
                  value={variantCount}
                  onChange={(e) => setVariantCount(Number(e.target.value) || 4)}
                />
              </Field>
              <Field label="Tiền tố mã đề (VD: 10 → 101, 102)">
                <input
                  className="t-input"
                  value={codePrefix}
                  onChange={(e) => setCodePrefix(e.target.value)}
                  maxLength={6}
                />
              </Field>
              <Field label={`Số câu bốc mỗi mã (trống = lấy đủ ${paperSet.total_questions} câu)`}>
                <input
                  type="number"
                  className="t-input tabular-nums"
                  min={1}
                  max={paperSet.total_questions}
                  placeholder={`Mặc định ${paperSet.total_questions} câu`}
                  value={questionsPerVariant}
                  onChange={(e) => setQuestionsPerVariant(e.target.value)}
                />
              </Field>
              <Field label="Trùng lặp tối đa giữa các mã (%)">
                <input
                  type="number"
                  className="t-input tabular-nums"
                  min={10}
                  max={100}
                  value={maxOverlapPct}
                  onChange={(e) => setMaxOverlapPct(Number(e.target.value) || 50)}
                />
              </Field>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => setShuffleQuestions(e.target.checked)}
                  />
                  <span className="t-small">Đảo thứ tự câu hỏi giữa các mã đề</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={shuffleOptions}
                    onChange={(e) => setShuffleOptions(e.target.checked)}
                  />
                  <span className="t-small">Đảo thứ tự phương án A, B, C, D (lưu đáp án từng mã)</span>
                </label>
              </div>
              <Btn variant="primary" loading={generating} disabled={!isOfficial} onClick={handleGenerate}>
                Sinh {variantCount} mã đề
              </Btn>
            </div>

            {err && <p className="t-field__error" role="alert">{err}</p>}

            <div>
              <strong style={{ display: 'block', marginBottom: 8 }}>Danh sách mã đề đã sinh ({variants.length})</strong>
              {variantsReq.loading && <Loading rows={2} />}
              {variantsReq.error && <ErrorState error={variantsReq.error} onRetry={variantsReq.reload} />}
              {!variantsReq.loading && variants.length === 0 ? (
                <EmptyState title="Chưa có mã đề nào" text="Bấm 'Sinh mã đề' ở trên khi Bộ đề đã đạt trạng thái Chính thức." />
              ) : (
                <div className="em-variant-grid">
                  {variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      className={`em-variant-card ${selectedVariant?.id === v.id ? 'is-active' : ''}`}
                      onClick={() => inspectVariant(v.id)}
                    >
                      <span className="t-small t-muted">Mã đề</span>
                      <strong className="tabular-nums" style={{ fontSize: 18, fontFamily: 'var(--font-sans)' }}>
                        {v.variant_code}
                      </strong>
                      <span className="t-small tabular-nums">
                        {v.total_questions} câu · {v.total_points} đ
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {loadingVariant && <Loading rows={3} />}
            {selectedVariant && !loadingVariant && (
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
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <strong>
                    Xem trước Mã đề {selectedVariant.variant_code} ({selectedVariant.total_questions} câu · {selectedVariant.total_points} điểm)
                  </strong>
                  <Btn small variant="secondary" onClick={() => window.print()}>
                    In đề &amp; đáp án
                  </Btn>
                </div>
                <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {selectedVariant.questions.map((q) => (
                    <div
                      key={q.bank_question_id}
                      style={{
                        padding: 12,
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                        <strong className="tabular-nums">Câu {q.order_no} ({q.points}đ)</strong>
                        {q.correct_labels.length > 0 && (
                          <span className="edu-code">Đáp án: {q.correct_labels.join(', ')}</span>
                        )}
                      </div>
                      <MathText text={q.prompt} />
                      {q.options.length > 0 && (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 6, marginTop: 8 }}>
                          {q.options.map((o) => (
                            <div
                              key={o.id}
                              className="t-small"
                              style={{ fontWeight: o.is_correct ? 700 : 400, color: o.is_correct ? 'var(--status-success)' : 'var(--text-primary)' }}
                            >
                              <strong>{o.label}.</strong> <MathText text={o.text} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'simulate' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="t-form-grid">
              <Field label="Sĩ số học viên mô phỏng (2–60)">
                <input
                  type="number"
                  className="t-input tabular-nums"
                  min={2}
                  max={60}
                  value={simStudents}
                  onChange={(e) => setSimStudents(Number(e.target.value) || 10)}
                />
              </Field>
              <Field label={`Số câu mỗi thí sinh (tối đa ${paperSet.total_questions})`}>
                <input
                  type="number"
                  className="t-input tabular-nums"
                  min={1}
                  max={paperSet.total_questions}
                  value={simQuestions}
                  onChange={(e) => setSimQuestions(Number(e.target.value) || 1)}
                />
              </Field>
              <Field label="Ngưỡng trùng tối đa cho phép (%)">
                <input
                  type="number"
                  className="t-input tabular-nums"
                  min={10}
                  max={100}
                  value={simMaxOverlapPct}
                  onChange={(e) => setSimMaxOverlapPct(Number(e.target.value) || 50)}
                />
              </Field>
            </div>

            <div className="t-actions">
              <Btn variant="primary" loading={simBusy} onClick={runSimulation}>
                Chạy mô phỏng chống trùng lặp
              </Btn>
            </div>

            {err && <p className="t-field__error" role="alert">{err}</p>}

            {simResult && (
              <>
                <div className="t-stats">
                  <div className="t-stat">
                    <span className="t-stat__label">Trùng lặp tối đa quan sát</span>
                    <strong className="t-stat__value tabular-nums">
                      {Math.round(simResult.max_overlap_observed * 1000) / 10}%
                    </strong>
                  </div>
                  <div className="t-stat">
                    <span className="t-stat__label">Trùng lặp trung bình</span>
                    <strong className="t-stat__value tabular-nums">
                      {Math.round(simResult.average_overlap_observed * 1000) / 10}%
                    </strong>
                  </div>
                  <div className="t-stat">
                    <span className="t-stat__label">Cặp thí sinh đạt ngưỡng</span>
                    <strong className="t-stat__value tabular-nums">
                      {simResult.within_threshold_pairs}/{simResult.total_pairs} ({simResult.feasible_rate_pct}%)
                    </strong>
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table className="em-heatmap-table">
                    <thead>
                      <tr>
                        <th>HV</th>
                        {Array.from({ length: simResult.display_count }, (_, idx) => (
                          <th key={idx}>#{idx + 1}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {simResult.pairwise_matrix.map((rowVals, rIdx) => (
                        <tr key={rIdx}>
                          <th>#{rIdx + 1}</th>
                          {rowVals.map((pct, cIdx) => {
                            if (rIdx === cIdx) return <td key={cIdx}>—</td>;
                            const cls =
                              pct <= simMaxOverlapPct
                                ? 'em-heatmap-cell-ok'
                                : pct <= simMaxOverlapPct + 15
                                  ? 'em-heatmap-cell-warn'
                                  : 'em-heatmap-cell-high';
                            return (
                              <td key={cIdx} className={cls}>
                                {pct}%
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
