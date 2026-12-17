/**
 * LMSPLUS — Kho Đề thi & Khảo thí (EXAM_BANK) đồng bộ giao diện EduMate 2 Kho
 * - Bố cục Split-pane: Cây thư mục Môn -> Chủ đề -> Chương -> Bài bên trái + Workspace bên phải
 * - 4 phân hệ: Câu hỏi thi (có Định cỡ & Drawer), Ma trận đề thi 2D, Bộ đề & Sinh mã đề, Bài tập đánh giá.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  AssignmentBankItem,
  AssignmentSubmissionType,
  AssetWorkflowStatus,
  BankQuestionRow,
  BankTreeCourse,
  ExamBlueprintItem,
  ExamBlueprintPreview,
  ExamPaperSetItem,
  QuestionDifficulty,
  QuestionType,
  masterApi,
} from '../../api';
import { BankFolderTreeSidebar, BankTreeSelectedNode } from '../../components/BankFolderTreeSidebar';
import { ExamMatrix2DBuilderModal, ExamMatrixDetailModal } from '../../components/ExamMatrix2DModal';
import { ExamTemplateBankPanel } from '../../components/ExamTemplateBankPanel';
import { LatexInputControl, MathText } from '../../components/LatexSupport';
import { OutcomeMultiSelectField } from '../../components/OutcomeHelpers';
import { PaperSetVariantsModal } from '../../components/PaperSetVariantsModal';
import { QuestionBankEduMatePanel } from '../../components/QuestionBankEduMatePanel';
import { QuestionDetailDrawer } from '../../components/QuestionDetailDrawer';
import { AssignmentDetailModal, getAssignmentQuestionCount } from '../../components/AssignmentDetailModal';
import { Badge,
  Btn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  Pagination,
  SearchInput,
  Tabs,
  errMsg,
  fmtDateTime,
  fromDateTimeLocal,
  label,
  useAsync,
  useDebounced,
  useToast, UiSelect } from '../../ui';
import type { SimpleCourseOption } from './BankWorkflowAndSharingPanels';
import {
  IconEdit,
  IconEye,
  IconHistory,
  IconLayers,
  IconPlus,
  IconSparkles,
  IconTrash,
} from '../../components/Icons';

type ExamBankSubTab = 'questions' | 'blueprints' | 'paper_sets' | 'exam_templates' | 'assignments';

export const ExamBankWorkspace: React.FC<{
  courses: SimpleCourseOption[];
  treeCourses: BankTreeCourse[];
  treeLoading: boolean;
  treeError: unknown;
  onRetryTree: () => void;
  selectedNode: BankTreeSelectedNode;
  onSelectNode: (node: BankTreeSelectedNode) => void;
  hideCourseHeader?: boolean;
  editableCourseIds: Set<string>;
  activeTab?: ExamBankSubTab;
  onTabChange?: (next: ExamBankSubTab) => void;
  reloadNonce: number;
  onReload: () => void;
  onOpenWorkflow: (assetId: string, onReturn?: () => void) => void;
  onOpenShare: (assetId: string, onReturn?: () => void) => void;
  onOpenImport: () => void;
  onOpenScanDuplicates: (prompt?: string, courseId?: string, onReturn?: () => void) => void;
  onOpenCreateQuestion: (courseId?: string) => void;
  onOpenEditQuestion?: (item: BankQuestionRow) => void;
}> = ({
  courses,
  treeCourses,
  treeLoading,
  treeError,
  onRetryTree,
  selectedNode,
  onSelectNode,
  hideCourseHeader = false,
  editableCourseIds,
  activeTab,
  onTabChange,
  reloadNonce,
  onReload,
  onOpenWorkflow,
  onOpenShare,
  onOpenImport,
  onOpenScanDuplicates,
  onOpenCreateQuestion,
  onOpenEditQuestion,
}) => {
  const toast = useToast();
  const [localSubTab, setLocalSubTab] = useState<ExamBankSubTab>('questions');
  const subTab = activeTab ?? localSubTab;
  const setSubTab = (next: ExamBankSubTab) => {
    if (onTabChange) onTabChange(next);
    else setLocalSubTab(next);
  };
  const [questionTypeFilter, setQuestionTypeFilter] = useState<QuestionType | ''>('');
  const [difficultyFilter, setDifficultyFilter] = useState<QuestionDifficulty | ''>('');
  const [statusFilter, setStatusFilter] = useState<AssetWorkflowStatus | ''>('');
  const [calibrationFilter, setCalibrationFilter] = useState<'all' | 'calibrated' | 'uncalibrated'>('all');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);
  const [drawerQuestion, setDrawerQuestion] = useState<BankQuestionRow | null>(null);
  const [detailAssignment, setDetailAssignment] = useState<AssignmentBankItem | null>(null);

  const [createBpOpen, setCreateBpOpen] = useState(false);
  const [editingBp, setEditingBp] = useState<ExamBlueprintItem | null>(null);
  const [detailBp, setDetailBp] = useState<ExamBlueprintItem | null>(null);
  const [deleteBpTarget, setDeleteBpTarget] = useState<ExamBlueprintItem | null>(null);

  const [createPaperSetOpen, setCreatePaperSetOpen] = useState(false);
  const [variantsPaperSet, setVariantsPaperSet] = useState<ExamPaperSetItem | null>(null);
  const [createExamAssignmentOpen, setCreateExamAssignmentOpen] = useState(false);
  const [savingPaperSet, setSavingPaperSet] = useState(false);
  const [deletePaperTarget, setDeletePaperTarget] = useState<ExamPaperSetItem | null>(null);
  const [previewState, setPreviewState] = useState<{
    bp: ExamBlueprintItem;
    loading: boolean;
    result: ExamBlueprintPreview | null;
    errorText: string | null;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BankQuestionRow | null>(null);

  const activeCourseId = selectedNode.level !== 'ALL' ? selectedNode.courseId : '';
  const activeTopicId =
    selectedNode.level === 'TOPIC' || selectedNode.level === 'CHAPTER' || selectedNode.level === 'LESSON'
      ? selectedNode.topicId || ''
      : '';
  const activeChapterId =
    selectedNode.level === 'CHAPTER' || selectedNode.level === 'LESSON' ? selectedNode.chapterId : '';
  const activeLessonId = selectedNode.level === 'LESSON' ? selectedNode.lessonId : '';

  const questionsReq = useAsync(
    () =>
      subTab === 'questions'
        ? masterApi.listQuestionBank({
            bank_scope: 'EXAM_BANK',
            course_id: activeCourseId || undefined,
            topic_id: activeTopicId || undefined,
            chapter_id: activeChapterId || undefined,
            lesson_id: activeLessonId || undefined,
            question_type: questionTypeFilter || undefined,
            difficulty: difficultyFilter || undefined,
            workflow_status: statusFilter || undefined,
            calibration_status: calibrationFilter,
            q: dq || undefined,
            page,
            page_size: pageSize,
          })
        : Promise.resolve(null),
    [
      subTab,
      activeCourseId,
      activeTopicId,
      activeChapterId,
      activeLessonId,
      questionTypeFilter,
      difficultyFilter,
      statusFilter,
      calibrationFilter,
      dq,
      page,
      pageSize,
      reloadNonce,
    ]
  );

  const blueprintsReq = useAsync(
    () => (subTab === 'blueprints' ? masterApi.listExamBlueprints(activeCourseId || undefined) : Promise.resolve(null)),
    [subTab, activeCourseId, reloadNonce]
  );

  const paperSetsReq = useAsync(
    () =>
      subTab === 'paper_sets'
        ? masterApi.listPaperSets({
            course_id: activeCourseId || undefined,
            workflow_status: statusFilter || undefined,
          })
        : Promise.resolve(null),
    [subTab, activeCourseId, statusFilter, reloadNonce]
  );

  const examAssignmentsReq = useAsync(
    () =>
      subTab === 'assignments'
        ? masterApi.listAssignmentBank({
            bank_scope: 'EXAM_BANK',
            course_id: activeCourseId || undefined,
            topic_id: activeTopicId || undefined,
            chapter_id: activeChapterId || undefined,
            lesson_id: activeLessonId || undefined,
            workflow_status: statusFilter || undefined,
            q: dq || undefined,
            page,
            page_size: pageSize,
          })
        : Promise.resolve(null),
    [subTab, activeCourseId, activeTopicId, activeChapterId, activeLessonId, statusFilter, dq, page, pageSize, reloadNonce]
  );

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
      setSubTab('paper_sets');
      onReload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được Bộ đề từ Ma trận', detail: errMsg(ex) });
    } finally {
      setSavingPaperSet(false);
    }
  };

  const canCreateBp = courses.some((c) => editableCourseIds.has(c.id)) || courses.length > 0;
  const questionItems = questionsReq.data?.items || [];

  return (
    <div className="em-bank-shell">
      <BankFolderTreeSidebar
        className="em-tree-desktop"
        bankScope="EXAM_BANK"
        courses={treeCourses}
        loading={treeLoading}
        error={treeError}
        onRetry={onRetryTree}
        hideCourseHeader={hideCourseHeader}
        selected={selectedNode}
        onSelect={(node) => {
          onSelectNode(node);
          setPage(1);
        }}
      />

      <div className="em-bank-main">
        <Tabs
          active={subTab}
          onChange={(next) => {
            setSubTab(next as typeof subTab);
            setPage(1);
          }}
          tabs={[
            { id: 'questions', label: 'Câu hỏi Khảo thí' },
            { id: 'blueprints', label: 'Ma trận Đề thi' },
            { id: 'paper_sets', label: 'Bộ đề gốc & Mã đề' },
            { id: 'exam_templates', label: 'Ngân hàng bài kiểm tra' },
            { id: 'assignments', label: 'Bài tập đánh giá' },
          ]}
        />

        {subTab === 'questions' ? (
          <QuestionBankEduMatePanel
            bankScope="EXAM_BANK"
            treeCourses={treeCourses}
            selectedNode={selectedNode}
            editableCourseIds={editableCourseIds}
            items={questionItems}
            total={questionsReq.data?.total || 0}
            page={page}
            pageSize={questionsReq.data?.page_size || 20}
            loading={questionsReq.loading}
            error={questionsReq.error}
            stats={questionsReq.data?.stats}
            search={q}
            onSearchChange={setQ}
            workflowFilter={statusFilter}
            onWorkflowFilterChange={setStatusFilter}
            questionTypeFilter={questionTypeFilter}
            onQuestionTypeFilterChange={setQuestionTypeFilter}
            difficultyFilter={difficultyFilter}
            onDifficultyFilterChange={setDifficultyFilter}
            calibrationFilter={calibrationFilter}
            onCalibrationFilterChange={setCalibrationFilter}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
            onRetry={questionsReq.reload}
            onReloadAll={onReload}
            onOpenMobileTree={() => setMobileTreeOpen(true)}
            onOpenDetailDrawer={(item) => setDrawerQuestion(item)}
            onOpenWorkflow={onOpenWorkflow}
            onOpenEdit={onOpenEditQuestion}
            onDeleteQuestion={(item) => setDeleteTarget(item)}
            onOpenCreate={() => onOpenCreateQuestion(activeCourseId || undefined)}
            onOpenImport={onOpenImport}
            canCreate={canCreateBp}
          />
        ) : subTab === 'exam_templates' ? (
          <ExamTemplateBankPanel
            bankScope="EXAM_BANK"
            courses={treeCourses}
            selectedNode={selectedNode}
            onOpenMobileTree={() => setMobileTreeOpen(true)}
            onChanged={onReload}
          />
        ) : (
          <div className="em-qb-main-card">
            <div className="em-qb-header">
              <div className="em-qb-header__title-wrap">
                <Btn small variant="secondary" className="em-mobile-tree-btn" onClick={() => setMobileTreeOpen(true)}>
                  Đề cương ({selectedNode.level === 'ALL' ? 'Tất cả' : selectedNode.title})
                </Btn>
                <div style={{ minWidth: 0 }}>
                  <h2 className="em-qb-heading">
                    {subTab === 'blueprints'
                      ? 'Ma trận Đề thi'
                      : subTab === 'paper_sets'
                        ? 'Bộ đề gốc & Mã đề'
                        : selectedNode.level === 'ALL'
                          ? 'Tất cả bài tập đánh giá'
                          : selectedNode.level === 'COURSE'
                            ? `Bài tập đánh giá môn ${selectedNode.title}`
                            : selectedNode.title}
                  </h2>
                  <p className="em-qb-subheading tabular-nums">
                    {subTab === 'blueprints'
                      ? blueprintsReq.loading && !blueprintsReq.data
                        ? 'Đang tải…'
                        : `Tổng ${blueprintsReq.data?.items.length ?? 0} ma trận đề thi`
                      : subTab === 'paper_sets'
                        ? paperSetsReq.loading && !paperSetsReq.data
                          ? 'Đang tải…'
                          : `Tổng ${paperSetsReq.data?.items.length ?? 0} bộ đề`
                        : examAssignmentsReq.loading && !examAssignmentsReq.data
                          ? 'Đang tải…'
                          : `Tổng ${examAssignmentsReq.data?.total ?? 0} bài tập đánh giá`}
                  </p>
                </div>
              </div>

              <div className="em-qb-toolbar-actions">
                {subTab === 'blueprints' && canCreateBp && (
                  <Btn small variant="primary" onClick={() => { setEditingBp(null); setCreateBpOpen(true); }} icon={<IconPlus size={14} />}>
                    Khởi tạo Ma trận Đề thi
                  </Btn>
                )}
                {subTab === 'paper_sets' && canCreateBp && (
                  <Btn small variant="primary" onClick={() => setCreatePaperSetOpen(true)} icon={<IconPlus size={14} />}>
                    Tạo Bộ đề kiểm tra
                  </Btn>
                )}
                {subTab === 'assignments' && canCreateBp && (
                  <Btn small variant="primary" onClick={() => setCreateExamAssignmentOpen(true)} icon={<IconPlus size={14} />}>
                    Tạo bài tập đánh giá
                  </Btn>
                )}
              </div>
            </div>

            {subTab !== 'blueprints' && (
              <div className={subTab === 'assignments' ? 'em-qb-filters-2' : undefined}>
                {subTab === 'assignments' && (
                  <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Tìm mã hoặc nội dung bài tập…" label="Tìm kiếm bài tập đánh giá" />
                )}
                <UiSelect
                  className="t-input"
                  style={subTab === 'paper_sets' ? { maxWidth: 260 } : undefined}
                  aria-label="Lọc theo trạng thái duyệt"
                  value={statusFilter}
                  onChange={(e) => { setStatusFilter(e.target.value as AssetWorkflowStatus | ''); setPage(1); }}
                >
                  <option value="">Mọi trạng thái quy trình</option>
                  <option value="DRAFT">Bản nháp</option>
                  <option value="REVIEW">Chờ duyệt</option>
                  <option value="APPROVED">Đã duyệt (chờ công bố)</option>
                  <option value="OFFICIAL">Chính thức</option>
                </UiSelect>
              </div>
            )}

          {subTab === 'blueprints' && (
            <>
              {blueprintsReq.loading && !blueprintsReq.data && <Loading rows={4} />}
              {blueprintsReq.error && <ErrorState error={blueprintsReq.error} onRetry={blueprintsReq.reload} />}
              {!blueprintsReq.loading && blueprintsReq.data && blueprintsReq.data.items.length === 0 && (
                <EmptyState
                  title="Chưa có ma trận đề thi nào"
                  text="Dựng ma trận đề thi 2D theo Chủ đề/Chương để kiểm tra tồn kho Chính thức và sinh đề tự động."
                />
              )}
              {blueprintsReq.data && blueprintsReq.data.items.length > 0 && (
                <div className={`t-table-card t-table-wrap${blueprintsReq.loading ? ' em-refreshing' : ''}`}>
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Ma trận đề thi</th>
                        <th>Phân bổ 4 mức độ &amp; tiêu chí</th>
                        <th className="num">Quy mô &amp; Duyệt</th>
                        <th className="actions">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {blueprintsReq.data.items.map((bp) => (
                        <tr key={bp.id}>
                          <td style={{ minWidth: 135 }}>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                              <span className="t-code-plain tabular-nums">{bp.code}</span>
                              <span className="t-small t-muted">{bp.course_code}</span>
                            </div>
                            <strong>{bp.title}</strong>
                            {bp.description && <div className="t-small t-muted">{bp.description}</div>}
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              {bp.rules.slice(0, 6).map((r, idx) => (
                                <span
                                  key={idx}
                                  className="t-code-plain tabular-nums"
                                  style={{ whiteSpace: 'normal', lineHeight: 1.35 }}
                                >
                                  {r.row_label || r.chapter_title || r.topic_title || 'Chung'} ·{' '}
                                  {r.difficulty ? label('difficulty', r.difficulty) : 'Mọi độ khó'} · {r.question_count}c
                                </span>
                              ))}
                              {bp.rules.length > 6 && (
                                <span className="t-small t-muted">+{bp.rules.length - 6} ô khác</span>
                              )}
                            </div>
                          </td>
                          <td className="num tabular-nums">
                            <div><strong>{bp.total_questions}</strong> câu · <strong>{bp.total_points}</strong>đ</div>
                            <div className="t-small t-muted">{bp.duration_minutes} phút</div>
                            <div style={{ marginTop: 4, display: 'flex', justifyContent: 'flex-end' }}>
                              <Badge kind="assetWorkflow" value={bp.workflow_status} />
                            </div>
                          </td>
                          <td className="t-actions-col">
                            <div className="t-course-row-actions">
                              <button
                                type="button"
                                className="t-icon-action"
                                onClick={() => setDetailBp(bp)}
                                aria-label={`Xem chi tiết ma trận ${bp.title}`}
                                title="Xem chi tiết ma trận đề thi"
                              >
                                <IconEye size={15} />
                              </button>
                              <button
                                type="button"
                                className="t-icon-action t-icon-action--primary"
                                onClick={() => runPreviewGenerate(bp)}
                                aria-label={`Sinh thử đề từ ma trận ${bp.title}`}
                                title="Sinh thử đề từ ma trận"
                              >
                                <IconSparkles size={15} />
                              </button>
                              {['DRAFT', 'REJECTED'].includes(bp.workflow_status) && editableCourseIds.has(bp.course_id) && (
                                <button
                                  type="button"
                                  className="t-icon-action"
                                  onClick={() => { setEditingBp(bp); setCreateBpOpen(true); }}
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
            </>
          )}

          {subTab === 'paper_sets' && (
            <>
              {paperSetsReq.loading && !paperSetsReq.data && <Loading rows={4} />}
              {paperSetsReq.error && <ErrorState error={paperSetsReq.error} onRetry={paperSetsReq.reload} />}
              {!paperSetsReq.loading && paperSetsReq.data && paperSetsReq.data.items.length === 0 && (
                <EmptyState
                  title="Chưa có bộ đề kiểm tra nào"
                  text="Tạo Bộ đề kiểm tra từ các câu hỏi Chính thức hoặc lưu trực tiếp từ Ma trận đề thi 2D."
                />
              )}
              {paperSetsReq.data && paperSetsReq.data.items.length > 0 && (
                <div className={`t-table-card t-table-wrap${paperSetsReq.loading ? ' em-refreshing' : ''}`}>
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Mã &amp; Tên bộ đề</th>
                        <th>Môn học</th>
                        <th className="num">Quy mô &amp; Mã đề</th>
                        <th>Trạng thái duyệt</th>
                        <th className="actions">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paperSetsReq.data.items.map((ps) => (
                        <tr key={ps.id}>
                          <td style={{ minWidth: 155 }}>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                              <span className="t-code-plain tabular-nums">{ps.code}</span>
                              {Number(ps.variants_count || 0) > 0 && (
                                <span className="t-code-plain tabular-nums">{ps.variants_count} mã đề</span>
                              )}
                            </div>
                            <strong>{ps.title}</strong>
                            {ps.description && <div className="t-small t-muted">{ps.description}</div>}
                          </td>
                          <td className="t-small">{ps.course_code ? `${ps.course_code} — ${ps.course_title}` : '—'}</td>
                          <td className="num tabular-nums">
                            <div><strong>{ps.total_questions}</strong> câu · <strong>{ps.total_points}</strong>đ</div>
                            <div className="t-small t-muted">{ps.duration_minutes} phút · Đạt ≥ {ps.pass_score_pct}%</div>
                          </td>
                          <td><Badge kind="assetWorkflow" value={ps.workflow_status} /></td>
                          <td className="t-actions-col">
                            <div className="t-course-row-actions">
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
            </>
          )}

          {subTab === 'assignments' && (
            <>
              {examAssignmentsReq.loading && !examAssignmentsReq.data && <Loading rows={4} />}
              {examAssignmentsReq.error && <ErrorState error={examAssignmentsReq.error} onRetry={examAssignmentsReq.reload} />}
              {!examAssignmentsReq.loading && examAssignmentsReq.data && examAssignmentsReq.data.items.length === 0 && (
                <EmptyState
                  title="Chưa có bài tập đánh giá nào trong Kho Đề thi"
                  text="Bài tập đánh giá trong Kho Đề thi cần được duyệt Chính thức trước khi giao vào kỳ thi/kiểm tra."
                />
              )}
              {examAssignmentsReq.data && examAssignmentsReq.data.items.length > 0 && (
                <>
                  <div className={`t-table-card t-table-wrap${examAssignmentsReq.loading ? ' em-refreshing' : ''}`}>
                    <table className="t-table em-assign-table">
                      <colgroup>
                        <col style={{ width: '28%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '14%' }} />
                        <col style={{ width: '18%' }} />
                        <col style={{ width: '20%' }} />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>Tên bài tập</th>
                          <th className="em-col-center">Điểm</th>
                          <th className="em-col-center">Số câu</th>
                          <th>Tính chất</th>
                          <th>Trạng thái</th>
                          <th className="actions">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {examAssignmentsReq.data.items.map((a: AssignmentBankItem) => (
                          <tr
                            key={a.id}
                            className="em-clickable-row"
                            onClick={(e) => {
                              if ((e.target as HTMLElement).closest('button, a, input')) return;
                              setDetailAssignment(a);
                            }}
                          >
                            <td>{a.title}</td>
                            <td className="em-col-center tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                              {a.max_score}
                            </td>
                            <td className="em-col-center tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                              {getAssignmentQuestionCount(a)}
                            </td>
                            <td>{a.is_mandatory === false ? 'Tự chọn' : 'Bắt buộc'}</td>
                            <td>
                              <Badge kind="assetWorkflow" value={a.workflow_status || 'DRAFT'} />
                            </td>
                            <td className="t-actions-col" onClick={(e) => e.stopPropagation()}>
                              <div className="t-course-row-actions">
                                <button
                                  type="button"
                                  className="t-icon-action"
                                  onClick={() => setDetailAssignment(a)}
                                  aria-label={`Xem chi tiết bài tập ${a.title}`}
                                  title="Xem chi tiết bài tập"
                                >
                                  <IconEye size={15} />
                                </button>
                                {a.asset_id && (
                                  <button
                                    type="button"
                                    className="t-icon-action"
                                    onClick={() => onOpenWorkflow(a.asset_id!)}
                                    aria-label={`Quy trình duyệt bài tập ${a.title}`}
                                    title="Quy trình duyệt & phiên bản"
                                  >
                                    <IconHistory size={15} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    page={page}
                    pageSize={examAssignmentsReq.data.page_size}
                    total={examAssignmentsReq.data.total}
                    itemLabel="bài tập đánh giá"
                    alwaysShow
                    onChange={setPage}
                    onPageSizeChange={(nextSize) => {
                      setPageSize(nextSize);
                      setPage(1);
                    }}
                  />
                </>
              )}
            </>
          )}
          </div>
        )}
      </div>

      {mobileTreeOpen && (
        <Modal title="Chọn thư mục Kho Đề thi" onClose={() => setMobileTreeOpen(false)} width={440}>
          <BankFolderTreeSidebar
            bankScope="EXAM_BANK"
            courses={treeCourses}
            loading={treeLoading}
            error={treeError}
            onRetry={onRetryTree}
            hideCourseHeader={hideCourseHeader}
            selected={selectedNode}
            onSelect={(node) => {
              onSelectNode(node);
              setPage(1);
            }}
            onCloseMobile={() => setMobileTreeOpen(false)}
          />
        </Modal>
      )}

      <QuestionDetailDrawer
        question={
          drawerQuestion
            ? questionsReq.data?.items.find((x) => x.id === drawerQuestion.id) || drawerQuestion
            : null
        }
        canEdit={Boolean(onOpenEditQuestion && drawerQuestion?.course_id && editableCourseIds.has(drawerQuestion.course_id))}
        onClose={() => setDrawerQuestion(null)}
        onEdit={(qRow) => {
          setDrawerQuestion(null);
          onOpenEditQuestion?.(qRow);
        }}
        onDelete={(qRow) => {
          setDrawerQuestion(null);
          setDeleteTarget(qRow);
        }}
        onOpenWorkflow={(assetId) => {
          const prevQ = drawerQuestion;
          setDrawerQuestion(null);
          onOpenWorkflow(assetId, prevQ ? () => setDrawerQuestion(prevQ) : undefined);
        }}
        onOpenShare={(assetId) => {
          const prevQ = drawerQuestion;
          setDrawerQuestion(null);
          onOpenShare(assetId, prevQ ? () => setDrawerQuestion(prevQ) : undefined);
        }}
        onScanDuplicates={(promptText, cid) => {
          const prevQ = drawerQuestion;
          setDrawerQuestion(null);
          onOpenScanDuplicates(promptText, cid, prevQ ? () => setDrawerQuestion(prevQ) : undefined);
        }}
      />

      <AssignmentDetailModal
        assignment={
          detailAssignment
            ? examAssignmentsReq.data?.items.find((x) => x.id === detailAssignment.id) || detailAssignment
            : null
        }
        onClose={() => setDetailAssignment(null)}
        onOpenWorkflow={(assetId) => {
          const prevA = detailAssignment;
          setDetailAssignment(null);
          onOpenWorkflow(assetId, prevA ? () => setDetailAssignment(prevA) : undefined);
        }}
        onOpenShare={(assetId) => {
          const prevA = detailAssignment;
          setDetailAssignment(null);
          onOpenShare(assetId, prevA ? () => setDetailAssignment(prevA) : undefined);
        }}
      />

      <ExamMatrix2DBuilderModal
        open={createBpOpen}
        courses={courses}
        defaultCourseId={activeCourseId || courses[0]?.id || ''}
        existing={editingBp}
        onClose={() => { setCreateBpOpen(false); setEditingBp(null); }}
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
          runPreviewGenerate(bp);
        }}
        onEdit={(bp) => {
          setDetailBp(null);
          setEditingBp(bp);
          setCreateBpOpen(true);
        }}
      />

      <PaperSetVariantsModal
        paperSet={variantsPaperSet}
        onClose={() => setVariantsPaperSet(null)}
        onChanged={onReload}
        onOpenWorkflow={(assetId) => {
          setVariantsPaperSet(null);
          onOpenWorkflow(assetId);
        }}
      />

      {previewState && (
        <Modal
          title={`Sinh thử đề theo ma trận · ${previewState.bp.title}`}
          onClose={() => setPreviewState(null)}
          width={760}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setPreviewState(null)} disabled={savingPaperSet}>
                Đóng
              </Btn>
              {previewState.result && (
                <Btn variant="primary" loading={savingPaperSet} onClick={handleCreatePaperSetFromPreview}>
                  Lưu thành Bộ đề kiểm tra
                </Btn>
              )}
            </>
          }
        >
          {previewState.loading && <Loading rows={3} />}
          {!previewState.loading && previewState.errorText && (
            <div className="m-semantic-notice" data-tone="danger" style={{ padding: 16 }}>
              <strong>Không đủ câu hỏi Chính thức đạt chuẩn ma trận</strong>
              <p style={{ margin: '8px 0 0 0', maxWidth: '72ch' }}>{previewState.errorText}</p>
            </div>
          )}
          {!previewState.loading && previewState.result && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="m-semantic-notice" data-tone="success" style={{ padding: 12 }}>
                Đã rút trích thành công <strong className="tabular-nums">{previewState.result.total_selected}</strong> câu hỏi Chính thức (tổng <strong className="tabular-nums">{previewState.result.total_points}</strong> điểm).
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
                      <span className="tabular-nums"><strong>Câu {idx + 1}</strong> · {pq.points} điểm</span>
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

      {deleteTarget && (
        <ConfirmDialog
          title={deleteTarget.asset_code ? `Xóa câu hỏi thi "${deleteTarget.asset_code}"?` : 'Xóa câu hỏi thi này?'}
          message="Câu hỏi sẽ bị xóa mềm khỏi Kho Đề thi."
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteQuestionBankItem(deleteTarget.id);
              setDeleteTarget(null);
              toast({ tone: 'info', title: 'Đã xóa câu hỏi khỏi Kho Đề thi' });
              onReload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không xóa được câu hỏi', detail: errMsg(ex) });
            }
          }}
        />
      )}

      {deleteBpTarget && (
        <ConfirmDialog
          title={`Xóa Ma trận đề "${deleteBpTarget.title}"?`}
          message="Ma trận sẽ bị xóa mềm khỏi Kho Đề thi."
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setDeleteBpTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteExamBlueprint(deleteBpTarget.id);
              setDeleteBpTarget(null);
              toast({ tone: 'info', title: 'Đã xóa Ma trận đề thi' });
              onReload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không xóa được ma trận', detail: errMsg(ex) });
            }
          }}
        />
      )}

      {createPaperSetOpen && (
        <CreatePaperSetModal
          courses={courses}
          defaultCourseId={activeCourseId || courses[0]?.id || ''}
          onClose={() => setCreatePaperSetOpen(false)}
          onCreated={() => {
            setCreatePaperSetOpen(false);
            toast({ tone: 'success', title: 'Đã tạo Bộ đề kiểm tra mới (Bản nháp)' });
            onReload();
          }}
        />
      )}

      {createExamAssignmentOpen && (
        <CreateExamAssignmentModal
          courses={courses}
          defaultCourseId={activeCourseId || courses[0]?.id || ''}
          onClose={() => setCreateExamAssignmentOpen(false)}
          onCreated={() => {
            setCreateExamAssignmentOpen(false);
            toast({ tone: 'success', title: 'Đã tạo Bài tập đánh giá mới trong Kho Đề thi' });
            onReload();
          }}
        />
      )}

      {deletePaperTarget && (
        <ConfirmDialog
          title={`Xóa bộ đề "${deletePaperTarget.title}"?`}
          message="Bộ đề sẽ bị xóa mềm khỏi Kho Đề thi."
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
  defaultCourseId: string;
  onClose: () => void;
  onCreated: () => void;
}> = ({ courses, defaultCourseId, onClose, onCreated }) => {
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
      title="Tạo Bộ đề kiểm tra từ câu hỏi Chính thức"
      onClose={onClose}
      width={780}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="create-paperset-form" loading={busy}>
            Tạo Bộ đề (Bản nháp)
          </Btn>
        </>
      }
    >
      <form id="create-paperset-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Môn học" required>
          <UiSelect className="t-input" value={courseId} onChange={(e) => { setCourseId(e.target.value); setSelectedPoints({}); }}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.code} - {c.title}</option>
            ))}
          </UiSelect>
        </Field>
        <Field label="Mã bộ đề">
          <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: DE-GK-01" />
        </Field>
        <Field label="Tên bộ đề kiểm tra" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Đề kiểm tra Giữa kỳ số 01" required />
        </Field>
        <Field label="Thời lượng (phút)">
          <input type="number" className="t-input tabular-nums" min={1} max={300} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value) || 45)} />
        </Field>
        <Field label="Điểm đạt (%)">
          <input type="number" className="t-input tabular-nums" min={0} max={100} value={passScorePct} onChange={(e) => setPassScorePct(Number(e.target.value) || 50)} />
        </Field>
        <Field label="Mô tả bộ đề" wide>
          <input className="t-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ghi chú phạm vi và đối tượng sử dụng…" />
        </Field>
        <div className="t-field t-field--wide">
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32, cursor: 'pointer' }}>
            <input type="checkbox" checked={shuffleQuestions} onChange={(e) => setShuffleQuestions(e.target.checked)} />
            <span>Trộn thứ tự câu hỏi khi mở thi</span>
          </label>
        </div>

        <div className="t-field t-field--wide" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="t-field__label">Chọn câu hỏi Chính thức trong Kho Đề thi ({Object.keys(selectedPoints).length} câu đã chọn)</span>
          {officialQsReq.loading && <Loading rows={3} />}
          {!officialQsReq.loading && officialQs.length === 0 && (
            <EmptyState title="Môn học chưa có câu hỏi Chính thức trong Kho Đề thi" text="Hãy duyệt và công bố Chính thức ít nhất 1 câu hỏi thi trước khi lập Bộ đề." />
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
                        <div className="t-small" style={{ fontWeight: 600 }}><MathText text={item.prompt} /></div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                          <Badge kind="difficulty" value={item.difficulty} />
                          <span className="t-small t-muted">{label('questionType', item.question_type)}</span>
                        </div>
                      </div>
                    </label>
                    {picked && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span className="t-small">Điểm:</span>
                        <input
                          type="number"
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

        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};

const CreateExamAssignmentModal: React.FC<{
  courses: SimpleCourseOption[];
  defaultCourseId: string;
  onClose: () => void;
  onCreated: () => void;
}> = ({ courses, defaultCourseId, onClose, onCreated }) => {
  const [courseId, setCourseId] = useState(defaultCourseId || courses[0]?.id || '');
  const [outcomeIds, setOutcomeIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [submissionType, setSubmissionType] = useState<AssignmentSubmissionType>('MIXED');
  const [maxScore, setMaxScore] = useState(10);
  const [dueAt, setDueAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId || !title.trim() || !instructions.trim()) {
      setErr('Vui lòng chọn môn học, tiêu đề và yêu cầu bài tập.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await masterApi.createAssignmentBankItem({
        course_id: courseId,
        bank_scope: 'EXAM_BANK',
        title: title.trim(),
        instructions: instructions.trim(),
        submission_type: submissionType,
        max_score: Number(maxScore) || 10,
        due_at: fromDateTimeLocal(dueAt),
        outcome_ids: outcomeIds,
      });
      onCreated();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo Bài tập đánh giá (Kho Đề thi)"
      onClose={onClose}
      width={680}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="create-exam-asg-form" loading={busy}>
            Lưu Bản nháp
          </Btn>
        </>
      }
    >
      <form id="create-exam-asg-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Môn học" required wide>
          <UiSelect className="t-input" value={courseId} onChange={(e) => { setCourseId(e.target.value); setOutcomeIds([]); }}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.code} - {c.title}</option>
            ))}
          </UiSelect>
        </Field>
        <Field label="Tên bài tập đánh giá" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Tiểu luận cuối kỳ" required />
        </Field>
        <Field label="Hình thức nộp">
          <UiSelect className="t-input" value={submissionType} onChange={(e) => setSubmissionType(e.target.value as AssignmentSubmissionType)}>
            <option value="MIXED">Văn bản / Tệp / Liên kết</option>
            <option value="ONLINE_DIRECT">Làm trực tuyến</option>
            <option value="FILE">Nộp tệp đính kèm</option>
            <option value="TEXT">Văn bản trực tuyến</option>
            <option value="LINK">Liên kết ngoài</option>
          </UiSelect>
        </Field>
        <Field label="Thang điểm tối đa">
          <input type="number" className="t-input tabular-nums" min={1} max={100} value={maxScore} onChange={(e) => setMaxScore(Number(e.target.value) || 10)} />
        </Field>
        <Field label="Hạn nộp (Ngày & giờ kết thúc)" hint="Để trống nếu không giới hạn thời gian nộp" wide>
          <input type="datetime-local" className="t-input tabular-nums" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
        </Field>
        <Field label="Yêu cầu đề bài" required wide>
          <LatexInputControl
            as="textarea"
            rows={4}
            value={instructions}
            onChange={setInstructions}
            placeholder="Mô tả chi tiết đề bài đánh giá (hỗ trợ $...$ cho công thức LaTeX)…"
            ariaLabel="Yêu cầu đề bài"
            required
          />
        </Field>
        <div className="t-field--wide" style={{ gridColumn: '1 / -1' }}>
          <OutcomeMultiSelectField
            courseId={courseId}
            selectedIds={outcomeIds}
            onChange={setOutcomeIds}
          />
        </div>
        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};
