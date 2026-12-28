/**
 * Tab Ngân hàng đề thi (chỉ thuộc Kho khảo thí — EXAM_BANK):
 * - Danh sách Bộ đề gốc & Quản lý sinh mã đề trộn chống trùng lặp.
 */
import React, { useState } from 'react';
import { AssetWorkflowStatus, ExamPaperSetItem, masterApi } from '../../../api';
import { BankTreeSelectedNode } from '../../../components/BankFolderTreeSidebar';
import { IconEye, IconHistory, IconLayers, IconPlus, IconTrash } from '../../../components/Icons';
import { MathText } from '../../../components/LatexSupport';
import { PaperSetVariantsModal } from '../../../components/PaperSetVariantsModal';
import {
  Badge,
  Btn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  UiSelect,
  errMsg,
  fmtScore,
  label,
  useAsync,
  useToast,
  NumberInput,
} from '../../../ui';
import type { SimpleCourseOption } from '../BankWorkflowAndSharingPanels';
import { CurriculumLocationCard } from './shared';

export interface PaperSetsBankTabProps {
  courses: SimpleCourseOption[];
  lockedCourseId?: string;
  selectedNode: BankTreeSelectedNode;
  editableCourseIds: Set<string>;
  reloadNonce: number;
  onReload: () => void;
  onOpenMobileTree: () => void;
  onOpenWorkflow: (assetId: string) => void;
}

export const PaperSetsBankTab: React.FC<PaperSetsBankTabProps> = ({
  courses,
  lockedCourseId = '',
  selectedNode,
  editableCourseIds,
  reloadNonce,
  onReload,
  onOpenMobileTree,
  onOpenWorkflow,
}) => {
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState<AssetWorkflowStatus | ''>('');
  const [createPaperSetOpen, setCreatePaperSetOpen] = useState(false);
  const [variantsPaperSet, setVariantsPaperSet] = useState<ExamPaperSetItem | null>(null);
  const [deletePaperTarget, setDeletePaperTarget] = useState<ExamPaperSetItem | null>(null);

  const activeCourseId = selectedNode.level !== 'ALL' ? selectedNode.courseId : '';
  const canCreate = courses.some((c) => editableCourseIds.has(c.id)) || courses.length > 0;

  const paperSetsReq = useAsync(
    () =>
      masterApi.listPaperSets({
        course_id: activeCourseId || undefined,
        workflow_status: statusFilter || undefined,
      }),
    [activeCourseId, statusFilter, reloadNonce]
  );

  const items = paperSetsReq.data?.items || [];

  return (
    <div className="em-qb-main-card">
      <div className="em-qb-header">
        <div className="em-qb-header__title-wrap">
          <Btn small variant="secondary" className="em-mobile-tree-btn" onClick={onOpenMobileTree}>
            Đề cương ({selectedNode.level === 'ALL' ? 'Tất cả' : selectedNode.title})
          </Btn>
          <div style={{ minWidth: 0 }}>
            <h2 className="em-qb-heading">Ngân hàng đề thi</h2>
            <p className="em-qb-subheading tabular-nums">
              {paperSetsReq.loading && !paperSetsReq.data ? 'Đang tải…' : `Tổng ${items.length} bộ đề thi`}
            </p>
          </div>
        </div>

        <div className="em-qb-toolbar-actions">
          {canCreate && (
            <Btn small variant="primary" onClick={() => setCreatePaperSetOpen(true)} icon={<IconPlus size={14} />}>
              Tạo đề thi mới
            </Btn>
          )}
        </div>
      </div>

      <div>
        <UiSelect
          className="t-input"
          style={{ maxWidth: 260 }}
          aria-label="Lọc theo trạng thái duyệt"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as AssetWorkflowStatus | '')}
        >
          <option value="">Mọi trạng thái quy trình</option>
          <option value="DRAFT">Bản nháp</option>
          <option value="REVIEW">Chờ duyệt</option>
          <option value="APPROVED">Đã duyệt (chờ công bố)</option>
          <option value="OFFICIAL">Chính thức</option>
        </UiSelect>
      </div>

      {paperSetsReq.loading && !paperSetsReq.data && <Loading rows={4} />}
      {paperSetsReq.error && <ErrorState error={paperSetsReq.error} onRetry={paperSetsReq.reload} />}
      {!paperSetsReq.loading && paperSetsReq.data && items.length === 0 && (
        <EmptyState
          title="Chưa có bộ đề thi nào"
          text="Tạo đề thi từ các câu hỏi Chính thức hoặc lưu trực tiếp từ Ma trận đề thi 2D."
        />
      )}
      {items.length > 0 && (
        <div className={`t-table-card t-table-wrap${paperSetsReq.loading ? ' em-refreshing' : ''}`}>
          <table
            className="t-table t-course-table t-sub-compact"
            style={{ tableLayout: 'fixed', width: '100%', minWidth: 1080 }}
          >
            <colgroup>
              <col style={{ width: '11%' }} />
              <col style={{ width: '21%' }} />
              <col style={{ width: '18%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '10%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className="t-code-col">Mã bộ đề</th>
                <th>Tên bộ đề</th>
                <th>Môn học</th>
                <th className="t-num-col">Số câu</th>
                <th className="t-num-col">Điểm</th>
                <th className="t-num-col">Thời lượng (phút)</th>
                <th className="t-num-col">Mã đề</th>
                <th>Trạng thái</th>
                <th className="t-actions-col">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((ps) => (
                <tr key={ps.id}>
                  <td className="t-code-col">{ps.code || '—'}</td>
                  <td style={{ minWidth: 155 }}>
                    <div className="trn-cell-stack">
                      <strong>{ps.title}</strong>
                      {ps.description && <div className="t-small t-muted">{ps.description}</div>}
                    </div>
                  </td>
                  <td className="t-small">{ps.course_code ? `${ps.course_code} — ${ps.course_title}` : '—'}</td>
                  <td className="t-num-col tabular-nums">{ps.total_questions}</td>
                  <td className="t-num-col tabular-nums">{fmtScore(ps.total_points)}</td>
                  <td className="t-num-col tabular-nums">{ps.duration_minutes}</td>
                  <td className="t-num-col tabular-nums">{Number(ps.variants_count || 0)}</td>
                  <td>
                    <Badge kind="assetWorkflow" value={ps.workflow_status} />
                  </td>
                  <td className="t-actions-col">
                    <div className="t-course-row-actions">
                      <button
                        type="button"
                        className="t-icon-action"
                        onClick={() => setVariantsPaperSet(ps)}
                        aria-label={`Xem chi tiết bộ đề ${ps.title}`}
                        title="Xem chi tiết bộ đề & mã đề"
                      >
                        <IconEye size={15} />
                      </button>
                      <button
                        type="button"
                        className="t-icon-action t-icon-action--primary"
                        onClick={() => setVariantsPaperSet(ps)}
                        aria-label={`Quản lý mã đề bộ đề ${ps.title}`}
                        title="Quản lý mã đề & trộn câu"
                      >
                        <IconLayers size={15} />
                      </button>
                      {ps.asset_id && (
                        <button
                          type="button"
                          className="t-icon-action"
                          onClick={() => onOpenWorkflow(ps.asset_id!)}
                          aria-label={`Quy trình duyệt bộ đề ${ps.title}`}
                          title="Quy trình duyệt & phiên bản"
                        >
                          <IconHistory size={15} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="t-icon-action t-icon-action--danger"
                        onClick={() => setDeletePaperTarget(ps)}
                        aria-label={`Xóa bộ đề ${ps.title}`}
                        title="Xóa bộ đề"
                      >
                        <IconTrash size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <PaperSetVariantsModal
        paperSet={variantsPaperSet}
        onClose={() => setVariantsPaperSet(null)}
        onChanged={onReload}
        onOpenWorkflow={(assetId) => {
          setVariantsPaperSet(null);
          onOpenWorkflow(assetId);
        }}
      />

      {createPaperSetOpen && (
        <CreatePaperSetModal
          courses={courses}
          lockedCourseId={lockedCourseId}
          defaultCourseId={lockedCourseId || activeCourseId || courses[0]?.id || ''}
          onClose={() => setCreatePaperSetOpen(false)}
          onCreated={() => {
            setCreatePaperSetOpen(false);
            toast({ tone: 'success', title: 'Đã tạo Bộ đề thi mới (Bản nháp)' });
            onReload();
          }}
        />
      )}

      {deletePaperTarget && (
        <ConfirmDialog
          title={`Xóa bộ đề "${deletePaperTarget.title}"?`}
          message="Bộ đề sẽ bị xóa mềm khỏi Kho khảo thí."
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setDeletePaperTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deletePaperSet(deletePaperTarget.id);
              setDeletePaperTarget(null);
              toast({ tone: 'info', title: 'Đã xóa bộ đề' });
              onReload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không xóa được bộ đề', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </div>
  );
};

const CreatePaperSetModal: React.FC<{
  courses: SimpleCourseOption[];
  lockedCourseId?: string;
  defaultCourseId: string;
  onClose: () => void;
  onCreated: () => void;
}> = ({ courses, lockedCourseId = '', defaultCourseId, onClose, onCreated }) => {
  const [courseId, setCourseId] = useState(defaultCourseId || courses[0]?.id || '');
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [passScorePct, setPassScorePct] = useState(50);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [selectedPoints, setSelectedPoints] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const officialQsReq = useAsync(
    () =>
      courseId
        ? masterApi.listQuestionBank({
            course_id: courseId,
            bank_scope: 'EXAM_BANK',
            only_official: 1,
            page_size: 100,
          })
        : Promise.resolve(null),
    [courseId]
  );
  const officialQs = officialQsReq.data?.items || [];

  const toggleQuestion = (qId: string, defaultPts: number) => {
    setSelectedPoints((prev) => {
      const next = { ...prev };
      if (next[qId] !== undefined) delete next[qId];
      else next[qId] = defaultPts || 1;
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const picked = Object.entries(selectedPoints).map(([bank_question_id, points]) => ({
      bank_question_id,
      points: Number(points) || 1,
    }));
    if (!courseId || !title.trim() || picked.length === 0) {
      setErr('Vui lòng chọn môn học, nhập tên bộ đề và chọn ít nhất 1 câu hỏi Chính thức.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await masterApi.createPaperSet({
        course_id: courseId,
        code: code.trim() || undefined,
        title: title.trim(),
        description: description.trim(),
        duration_minutes: Number(durationMinutes) || 45,
        pass_score_pct: Number(passScorePct) || 50,
        shuffle_questions: shuffleQuestions,
        questions: picked,
      });
      onCreated();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      titleBadge={<Badge kind="bankScope" value="EXAM_BANK" />}
      title="Tạo Bộ đề thi từ câu hỏi Chính thức"
      onClose={onClose}
      width={780}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" type="submit" form="create-paperset-form" loading={busy}>
            Tạo Bộ đề (Bản nháp)
          </Btn>
        </>
      }
    >
      <form id="create-paperset-form" className="t-form-grid" onSubmit={submit}>
        <CurriculumLocationCard
          courses={courses}
          courseId={courseId}
          hideCourseSelect={Boolean(lockedCourseId)}
          courseOnly
          onChange={(next) => {
            setCourseId(next.courseId);
            setSelectedPoints({});
          }}
        />
        <Field label="Mã bộ đề" wide>
          <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: DE-GK-01" />
        </Field>
        <Field label="Tên bộ đề thi" required wide>
          <input
            className="t-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Đề thi Giữa kỳ số 01"
            required
          />
        </Field>
        <Field label="Thời lượng (phút)">
          <NumberInput
            className="t-input tabular-nums"
            min={1}
            max={300}
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value) || 45)}
          />
        </Field>
        <Field label="Điểm đạt (%)">
          <NumberInput
            className="t-input tabular-nums"
            min={0}
            max={100}
            value={passScorePct}
            onChange={(e) => setPassScorePct(Number(e.target.value) || 50)}
          />
        </Field>
        <Field label="Mô tả bộ đề" wide>
          <input
            className="t-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ghi chú phạm vi và đối tượng sử dụng…"
          />
        </Field>
        <div className="t-field t-field--wide">
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32, cursor: 'pointer' }}>
            <input type="checkbox" checked={shuffleQuestions} onChange={(e) => setShuffleQuestions(e.target.checked)} />
            <span>Trộn thứ tự câu hỏi khi mở thi</span>
          </label>
        </div>

        <div className="t-field t-field--wide" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="t-field__label">
            Chọn câu hỏi Chính thức trong Kho khảo thí ({Object.keys(selectedPoints).length} câu đã chọn)
          </span>
          {officialQsReq.loading && <Loading rows={3} />}
          {!officialQsReq.loading && officialQs.length === 0 && (
            <EmptyState
              title="Môn học chưa có câu hỏi Chính thức trong Kho khảo thí"
              text="Hãy duyệt và công bố Chính thức ít nhất 1 câu hỏi thi trước khi lập Bộ đề."
            />
          )}
          {officialQs.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 280, overflowY: 'auto', paddingRight: 4 }}>
              {officialQs.map((item) => {
                const picked = selectedPoints[item.id] !== undefined;
                return (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: 10,
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${picked ? 'var(--accent)' : 'var(--border-subtle)'}`,
                      background: picked ? 'var(--bg-surface-subtle)' : 'var(--bg-surface)',
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minHeight: 32, cursor: 'pointer' }}>
                      <input type="checkbox" checked={picked} onChange={() => toggleQuestion(item.id, Number(item.points ?? 1))} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="t-small" style={{ fontWeight: 600 }}>
                          <MathText text={item.prompt} />
                        </div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                          <Badge kind="difficulty" value={item.difficulty} />
                          <span className="t-small t-muted">{label('questionType', item.question_type)}</span>
                        </div>
                      </div>
                    </label>
                    {picked && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span className="t-small">Điểm:</span>
                        <NumberInput
                          className="t-input tabular-nums"
                          style={{ width: 72 }}
                          min={0.25}
                          max={100}
                          step={0.25}
                          value={selectedPoints[item.id]}
                          onChange={(e) => setSelectedPoints((prev) => ({ ...prev, [item.id]: Number(e.target.value) || 1 }))}
                        />
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {err && (
          <p className="t-field__error t-field--wide" role="alert">
            {err}
          </p>
        )}
      </form>
    </Modal>
  );
};
