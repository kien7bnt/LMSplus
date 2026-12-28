/**
 * Tab Ma trận dùng chung cho cả 2 kho (dữ liệu tách biệt theo bank_scope):
 * - Kho giảng dạy (TEACHING_BANK): Ma trận kiểm tra
 * - Kho khảo thí (EXAM_BANK): Ma trận đề thi
 */
import React, { useState } from 'react';
import {
  BankScope,
  ExamBlueprintItem,
  ExamBlueprintPreview,
  masterApi,
} from '../../../api';
import { BankTreeSelectedNode } from '../../../components/BankFolderTreeSidebar';
import { ExamMatrix2DBuilderModal, ExamMatrixDetailModal } from '../../../components/ExamMatrix2DModal';
import { IconEdit, IconEye, IconHistory, IconPlus, IconSparkles, IconTrash } from '../../../components/Icons';
import { MathText } from '../../../components/LatexSupport';
import {
  Badge,
  Btn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Loading,
  Modal,
  errMsg,
  fmtScore,
  useAsync,
  useToast,
} from '../../../ui';
import type { SimpleCourseOption } from '../BankWorkflowAndSharingPanels';

export interface BlueprintBankTabProps {
  bankScope: BankScope;
  courses: SimpleCourseOption[];
  lockedCourseId?: string;
  selectedNode: BankTreeSelectedNode;
  editableCourseIds: Set<string>;
  reloadNonce: number;
  onReload: () => void;
  onOpenMobileTree: () => void;
  onOpenWorkflow: (assetId: string) => void;
  onSavedPaperSet?: () => void;
}

export const BlueprintBankTab: React.FC<BlueprintBankTabProps> = ({
  bankScope,
  courses,
  lockedCourseId = '',
  selectedNode,
  editableCourseIds,
  reloadNonce,
  onReload,
  onOpenMobileTree,
  onOpenWorkflow,
  onSavedPaperSet,
}) => {
  const toast = useToast();
  const isExamVault = bankScope === 'EXAM_BANK';
  const heading = isExamVault ? 'Ma trận đề thi' : 'Ma trận kiểm tra';
  const vaultLabel = isExamVault ? 'Kho khảo thí' : 'Kho giảng dạy';
  const createLabel = isExamVault ? 'Khởi tạo ma trận đề thi' : 'Khởi tạo ma trận kiểm tra';

  const activeCourseId = selectedNode.level !== 'ALL' ? selectedNode.courseId : '';
  const canCreateBp = courses.some((c) => editableCourseIds.has(c.id)) || courses.length > 0;

  const blueprintsReq = useAsync(
    () => masterApi.listExamBlueprints(activeCourseId || undefined, bankScope),
    [activeCourseId, bankScope, reloadNonce]
  );

  const [createBpOpen, setCreateBpOpen] = useState(false);
  const [editingBp, setEditingBp] = useState<ExamBlueprintItem | null>(null);
  const [detailBp, setDetailBp] = useState<ExamBlueprintItem | null>(null);
  const [deleteBpTarget, setDeleteBpTarget] = useState<ExamBlueprintItem | null>(null);
  const [savingPaperSet, setSavingPaperSet] = useState(false);
  const [previewState, setPreviewState] = useState<{
    bp: ExamBlueprintItem;
    loading: boolean;
    result: ExamBlueprintPreview | null;
    errorText: string | null;
  } | null>(null);

  const runPreviewGenerate = async (bp: ExamBlueprintItem) => {
    setPreviewState({ bp, loading: true, result: null, errorText: null });
    try {
      const res = await masterApi.previewGenerateExamBlueprint(bp.id);
      setPreviewState({ bp, loading: false, result: res, errorText: null });
    } catch (ex) {
      setPreviewState({ bp, loading: false, result: null, errorText: errMsg(ex) });
    }
  };

  const handleCreatePaperSetFromPreview = async () => {
    if (!previewState?.result) return;
    setSavingPaperSet(true);
    try {
      const ps = await masterApi.createPaperSetFromBlueprint(previewState.bp.id, {
        title: `Bộ đề từ ${previewState.bp.title}`,
      });
      toast({
        tone: 'success',
        title: `Đã lưu Bộ đề "${ps.title}"`,
        detail: `${ps.total_questions} câu Chính thức · Trạng thái Nháp (vào Quy trình để duyệt Chính thức trước khi sinh mã đề/mở thi).`,
      });
      setPreviewState(null);
      onSavedPaperSet?.();
      onReload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được Bộ đề từ ma trận', detail: errMsg(ex) });
    } finally {
      setSavingPaperSet(false);
    }
  };

  const items = blueprintsReq.data?.items || [];

  return (
    <div className="em-qb-main-card">
      <div className="em-qb-header">
        <div className="em-qb-header__title-wrap">
          <Btn small variant="secondary" className="em-mobile-tree-btn" onClick={onOpenMobileTree}>
            Đề cương ({selectedNode.level === 'ALL' ? 'Tất cả' : selectedNode.title})
          </Btn>
          <div style={{ minWidth: 0 }}>
            <h2 className="em-qb-heading">{heading}</h2>
            <p className="em-qb-subheading tabular-nums">
              {blueprintsReq.loading && !blueprintsReq.data
                ? 'Đang tải…'
                : `Tổng ${items.length} ${heading.toLowerCase()}`}
            </p>
          </div>
        </div>

        <div className="em-qb-toolbar-actions">
          {canCreateBp && (
            <Btn
              small
              variant="primary"
              onClick={() => {
                setEditingBp(null);
                setCreateBpOpen(true);
              }}
              icon={<IconPlus size={14} />}
            >
              {createLabel}
            </Btn>
          )}
        </div>
      </div>

      {blueprintsReq.loading && !blueprintsReq.data && <Loading rows={4} />}
      {blueprintsReq.error && <ErrorState error={blueprintsReq.error} onRetry={blueprintsReq.reload} />}
      {!blueprintsReq.loading && blueprintsReq.data && items.length === 0 && (
        <EmptyState
          title={`Chưa có ${heading.toLowerCase()} nào`}
          text={
            isExamVault
              ? 'Dựng ma trận đề thi 2D theo Chủ đề/Chương để kiểm tra tồn kho Chính thức và sinh đề thi tự động.'
              : 'Dựng ma trận kiểm tra 2D theo Chủ đề/Chương từ câu hỏi trong Kho giảng dạy.'
          }
        />
      )}
      {items.length > 0 && (
        <div className={`t-table-card t-table-wrap${blueprintsReq.loading ? ' em-refreshing' : ''}`}>
          <table
            className="t-table t-course-table t-sub-compact"
            style={{ tableLayout: 'fixed', width: '100%', minWidth: 980 }}
          >
            <colgroup>
              <col style={{ width: '13%' }} />
              <col style={{ width: '32%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '13%' }} />
              <col style={{ width: '14%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className="t-code-col">Mã ma trận</th>
                <th>Tên ma trận &amp; Phân bổ</th>
                <th className="t-num-col">Số câu</th>
                <th className="t-num-col">Điểm</th>
                <th className="t-num-col">Thời lượng (phút)</th>
                <th>Trạng thái</th>
                <th className="t-actions-col">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((bp) => (
                <tr key={bp.id}>
                  <td className="t-code-col">{bp.code || '—'}</td>
                  <td style={{ minWidth: 200 }}>
                    <div className="trn-cell-stack">
                      <strong>{bp.title}</strong>
                      <div className="t-small t-muted">
                        {[bp.course_code, bp.description].filter(Boolean).join(' · ') || '—'}
                      </div>
                      {bp.rules.length > 0 && (
                        <div className="t-small t-muted tabular-nums">
                          {bp.rules
                            .slice(0, 3)
                            .map((r) => `${r.row_label || r.chapter_title || r.topic_title || 'Chung'} (${r.question_count})`)
                            .join(' · ')}
                          {bp.rules.length > 3 ? ` +${bp.rules.length - 3}` : ''}
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="t-num-col tabular-nums">{bp.total_questions}</td>
                  <td className="t-num-col tabular-nums">{fmtScore(bp.total_points)}</td>
                  <td className="t-num-col tabular-nums">{bp.duration_minutes}</td>
                  <td>
                    <Badge kind="assetWorkflow" value={bp.workflow_status} />
                  </td>
                  <td className="t-actions-col">
                    <div className="t-course-row-actions">
                      <button
                        type="button"
                        className="t-icon-action"
                        onClick={() => setDetailBp(bp)}
                        aria-label={`Xem chi tiết ma trận ${bp.title}`}
                        title={`Xem chi tiết ${heading.toLowerCase()}`}
                      >
                        <IconEye size={15} />
                      </button>
                      <button
                        type="button"
                        className="t-icon-action t-icon-action--primary"
                        onClick={() => void runPreviewGenerate(bp)}
                        aria-label={`Sinh thử đề từ ma trận ${bp.title}`}
                        title="Sinh thử câu hỏi từ ma trận"
                      >
                        <IconSparkles size={15} />
                      </button>
                      {['DRAFT', 'REJECTED'].includes(bp.workflow_status) && editableCourseIds.has(bp.course_id) && (
                        <button
                          type="button"
                          className="t-icon-action"
                          onClick={() => {
                            setEditingBp(bp);
                            setCreateBpOpen(true);
                          }}
                          aria-label={`Chỉnh sửa ma trận ${bp.title}`}
                          title="Chỉnh sửa ma trận"
                        >
                          <IconEdit size={15} />
                        </button>
                      )}
                      {bp.asset_id && (
                        <button
                          type="button"
                          className="t-icon-action"
                          onClick={() => onOpenWorkflow(bp.asset_id!)}
                          aria-label={`Quy trình duyệt ma trận ${bp.title}`}
                          title="Quy trình duyệt & phiên bản"
                        >
                          <IconHistory size={15} />
                        </button>
                      )}
                      {editableCourseIds.has(bp.course_id) && (
                        <button
                          type="button"
                          className="t-icon-action t-icon-action--danger"
                          onClick={() => setDeleteBpTarget(bp)}
                          aria-label={`Xóa ma trận ${bp.title}`}
                          title="Xóa ma trận"
                        >
                          <IconTrash size={15} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ExamMatrix2DBuilderModal
        open={createBpOpen}
        bankScope={bankScope}
        courses={courses}
        lockedCourseId={lockedCourseId}
        defaultCourseId={lockedCourseId || activeCourseId || courses[0]?.id || ''}
        existing={editingBp}
        onClose={() => {
          setCreateBpOpen(false);
          setEditingBp(null);
        }}
        onSaved={() => {
          setCreateBpOpen(false);
          setEditingBp(null);
          onReload();
        }}
      />

      <ExamMatrixDetailModal
        blueprint={detailBp}
        onClose={() => setDetailBp(null)}
        onPreview={(bp) => {
          setDetailBp(null);
          void runPreviewGenerate(bp);
        }}
        onEdit={(bp) => {
          setDetailBp(null);
          setEditingBp(bp);
          setCreateBpOpen(true);
        }}
      />

      {previewState && (
        <Modal
          titleBadge={<Badge kind="bankScope" value={bankScope} />}
          title={`Sinh thử theo ma trận · ${previewState.bp.title}`}
          onClose={() => setPreviewState(null)}
          width={760}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setPreviewState(null)} disabled={savingPaperSet}>
                Đóng
              </Btn>
              {isExamVault && previewState.result && (
                <Btn variant="primary" loading={savingPaperSet} onClick={() => void handleCreatePaperSetFromPreview()}>
                  Lưu thành Bộ đề thi
                </Btn>
              )}
            </>
          }
        >
          {previewState.loading && <Loading rows={3} />}
          {!previewState.loading && previewState.errorText && (
            <div className="m-semantic-notice" data-tone="danger" style={{ padding: 16 }}>
              <strong>
                {isExamVault
                  ? 'Không đủ câu hỏi Chính thức đạt chuẩn ma trận'
                  : 'Chưa đủ câu hỏi đạt chuẩn ma trận trong Kho giảng dạy'}
              </strong>
              <p style={{ margin: '8px 0 0 0', maxWidth: '72ch' }}>{previewState.errorText}</p>
            </div>
          )}
          {!previewState.loading && previewState.result && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="m-semantic-notice" data-tone="success" style={{ padding: 12 }}>
                Đã rút trích thành công <strong className="tabular-nums">{previewState.result.total_selected}</strong> câu hỏi{' '}
                {isExamVault ? 'Chính thức ' : ''}(tổng <strong className="tabular-nums">{previewState.result.total_points}</strong> điểm).
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {previewState.result.questions.map((pq, idx) => (
                  <div
                    key={pq.id}
                    style={{
                      padding: 12,
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                      <span className="tabular-nums">
                        <strong>Câu {idx + 1}</strong> · {pq.points} điểm
                      </span>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <Badge kind="assetWorkflow" value={pq.workflow_status} />
                        <Badge kind="difficulty" value={pq.difficulty} />
                      </div>
                    </div>
                    <MathText text={pq.prompt} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </Modal>
      )}

      {deleteBpTarget && (
        <ConfirmDialog
          title={`Xóa ${heading.toLowerCase()} "${deleteBpTarget.title}"?`}
          message={`Ma trận sẽ bị xóa mềm khỏi ${vaultLabel}.`}
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setDeleteBpTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteExamBlueprint(deleteBpTarget.id);
              setDeleteBpTarget(null);
              toast({ tone: 'info', title: `Đã xóa ${heading.toLowerCase()}` });
              onReload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không xóa được ma trận', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </div>
  );
};
