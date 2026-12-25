/**
 * Hộp thoại Quét trùng lặp câu hỏi (Duplicate Scanner) chuẩn EduMate
 * Đối chiếu độ tương đồng tiếng Việt + công thức với toàn bộ kho được phép.
 */
import React, { useEffect, useState } from 'react';
import { BankScope, DuplicateQuestionScanResult, masterApi } from '../../../../api';
import type { SimpleCourseOption } from '../../BankWorkflowAndSharingPanels';
import { MathText } from '../../../../components/LatexSupport';
import { IconArrowLeft } from '../../../../components/Icons';
import { Badge, Btn, ConfirmDialog, Field, Modal, errMsg, label, useToast, UiSelect } from '../../../../ui';

interface DuplicateScannerModalProps {
  open: boolean;
  courses: SimpleCourseOption[];
  defaultCourseId?: string;
  defaultBankScope?: BankScope | 'ALL';
  defaultPrompt?: string;
  onClose: () => void;
  onBack?: () => void;
  onDeleted?: () => void;
}

export const DuplicateScannerModal: React.FC<DuplicateScannerModalProps> = ({
  open,
  courses,
  defaultCourseId = '',
  defaultBankScope = 'ALL',
  defaultPrompt = '',
  onClose,
  onBack,
  onDeleted,
}) => {
  const toast = useToast();
  const [prompt, setPrompt] = useState(defaultPrompt);
  const [courseId, setCourseId] = useState(defaultCourseId);
  const [bankScope, setBankScope] = useState<BankScope | 'ALL'>(defaultBankScope);
  const [thresholdPct, setThresholdPct] = useState(65);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<DuplicateQuestionScanResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; code: string } | null>(null);

  useEffect(() => {
    if (open) {
      setPrompt(defaultPrompt);
      setCourseId(defaultCourseId);
      setBankScope(defaultBankScope);
      setResult(null);
      setErr(null);
    }
  }, [open, defaultPrompt, defaultCourseId, defaultBankScope]);

  if (!open) return null;

  const runScan = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (prompt.trim().length < 3) {
      setErr('Vui lòng nhập tối thiểu 3 ký tự nội dung câu hỏi cần kiểm tra.');
      return;
    }
    setScanning(true);
    setErr(null);
    try {
      const res = await masterApi.checkDuplicateQuestions({
        prompt: prompt.trim(),
        course_id: courseId || undefined,
        bank_scope: bankScope,
        threshold: thresholdPct / 100,
      });
      setResult(res);
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setScanning(false);
    }
  };

  return (
    <>
      <Modal
        titleBadge={
          bankScope === 'ALL' ? (
            <>
              <Badge kind="bankScope" value="TEACHING_BANK" />
              <Badge kind="bankScope" value="EXAM_BANK" />
            </>
          ) : (
            <Badge kind="bankScope" value={bankScope} />
          )
        }
        title="Quét trùng lặp câu hỏi trong Ngân hàng"
        onClose={onClose}
        width={780}
        footer={
          <>
            {onBack && (
              <Btn variant="secondary" icon={<IconArrowLeft size={14} />} onClick={onBack} disabled={scanning}>
                Quay lại
              </Btn>
            )}
            <Btn variant="ghost" onClick={onClose} disabled={scanning}>
              Đóng
            </Btn>
            <Btn variant="primary" loading={scanning} onClick={() => runScan()}>
              Kiểm tra trùng lặp
            </Btn>
          </>
        }
      >
        <form onSubmit={runScan} className="t-form-grid">
          <Field label="Phạm vi môn học">
            <UiSelect className="t-input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">Tất cả môn học được phép</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} - {c.title}
                </option>
              ))}
            </UiSelect>
          </Field>

          <Field label="Phạm vi kho">
            <UiSelect className="t-input" value={bankScope} onChange={(e) => setBankScope(e.target.value as BankScope | 'ALL')}>
              <option value="ALL">Cả Kho giảng dạy &amp; Kho khảo thí</option>
              <option value="TEACHING_BANK">Chỉ Kho giảng dạy</option>
              <option value="EXAM_BANK">Chỉ Kho khảo thí</option>
            </UiSelect>
          </Field>

          <Field label="Ngưỡng tương đồng tối thiểu (%)" wide>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <input
                type="range"
                min={50}
                max={95}
                step={5}
                value={thresholdPct}
                onChange={(e) => setThresholdPct(Number(e.target.value))}
                style={{ flex: 1 }}
              />
              <span className="edu-code tabular-nums">{thresholdPct}%</span>
            </div>
          </Field>

          <Field label="Nội dung câu hỏi cần kiểm tra" required wide>
            <textarea
              className="t-input"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Dán nội dung câu hỏi muốn đối chiếu với toàn bộ ngân hàng…"
              required
            />
          </Field>

          {err && (
            <p className="t-field__error t-field--wide" role="alert">
              {err}
            </p>
          )}
        </form>

        {result && (
          <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              className="m-semantic-notice"
              data-tone={result.has_duplicates ? 'warning' : 'success'}
              style={{ padding: 12 }}
            >
              <strong>{result.has_duplicates ? 'Phát hiện câu hỏi tương đồng' : 'Nội dung có tính độc bản tốt'}</strong>
              <p className="t-small" style={{ margin: '4px 0 0 0' }}>
                {result.recommendation} (Đã quét <span className="tabular-nums">{result.total_scanned}</span> câu hỏi).
              </p>
            </div>

            {result.matches.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {result.matches.map((m) => (
                  <div
                    key={m.matched_question_id}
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
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span className="edu-code tabular-nums">
                          {m.similarity_pct}% · {m.verdict}
                        </span>
                        <span className="edu-code">{m.asset_code}</span>
                        <Badge kind="bankScope" value={m.bank_scope} />
                        <Badge kind="assetWorkflow" value={m.workflow_status} />
                        <Badge kind="difficulty" value={m.difficulty} />
                      </div>
                      {['DRAFT', 'REJECTED'].includes(m.workflow_status) && (
                        <Btn
                          small
                          variant="ghost"
                          onClick={() => setDeleteTarget({ id: m.matched_question_id, code: m.asset_code })}
                        >
                          Xóa bản trùng
                        </Btn>
                      )}
                    </div>
                    <div style={{ fontWeight: 500, maxWidth: '72ch' }}>
                      <MathText text={m.matched_prompt} />
                    </div>
                    <div className="t-small t-muted">
                      {m.course_code} — {m.course_title} · {label('questionType', m.question_type)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {deleteTarget && (
        <ConfirmDialog
          title={`Xóa câu hỏi trùng "${deleteTarget.code}"?`}
          message="Câu hỏi nháp này sẽ bị xóa mềm khỏi ngân hàng."
          confirmLabel="Xóa câu hỏi"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteQuestionBankItem(deleteTarget.id);
              setResult((prev) =>
                prev
                  ? {
                      ...prev,
                      matches: prev.matches.filter((m) => m.matched_question_id !== deleteTarget.id),
                    }
                  : null
              );
              setDeleteTarget(null);
              toast({ tone: 'info', title: 'Đã xóa câu hỏi trùng lặp' });
              onDeleted?.();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không xóa được câu hỏi', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </>
  );
};
