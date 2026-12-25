/**
 * Kho khảo thí (EXAM_BANK):
 * - Bố cục Split-pane: Cây đề cương bên trái + Workspace 3 tab bên phải:
 *   1. Ngân hàng câu hỏi (dùng chung khung QuestionBankEduMatePanel, dữ liệu EXAM_BANK)
 *   2. Ma trận đề thi (dùng chung khung BlueprintBankTab, dữ liệu EXAM_BANK)
 *   3. Ngân hàng đề thi (PaperSetsBankTab — riêng của Kho khảo thí)
 */
import React, { useState } from 'react';
import {
  AssetWorkflowStatus,
  BankQuestionRow,
  BankTreeCourse,
  QuestionDifficulty,
  QuestionType,
  masterApi,
} from '../../api';
import { BankFolderTreeSidebar, BankTreeSelectedNode } from '../../components/BankFolderTreeSidebar';
import { QuestionBankEduMatePanel } from './tabs/question-bank/QuestionBankEduMatePanel';
import { QuestionDetailDrawer } from './tabs/question-bank/QuestionDetailDrawer';
import { ConfirmDialog, Modal, Tabs, errMsg, useAsync, useDebounced, useToast } from '../../ui';
import type { SimpleCourseOption } from './BankWorkflowAndSharingPanels';
import { BlueprintBankTab } from './tabs/BlueprintBankTab';
import { PaperSetsBankTab } from './tabs/PaperSetsBankTab';

export type ExamBankSubTab = 'questions' | 'blueprints' | 'paper_sets';

export const ExamBankWorkspace: React.FC<{
  courses: SimpleCourseOption[];
  treeCourses: BankTreeCourse[];
  treeLoading: boolean;
  treeError: unknown;
  onRetryTree: () => void;
  selectedNode: BankTreeSelectedNode;
  onSelectNode: (node: BankTreeSelectedNode) => void;
  hideCourseHeader?: boolean;
  lockedCourseId?: string;
  editableCourseIds: Set<string>;
  activeTab?: ExamBankSubTab;
  onTabChange?: (next: ExamBankSubTab) => void;
  reloadNonce: number;
  onReload: () => void;
  onOpenWorkflow: (assetId: string, onReturn?: () => void) => void;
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
  lockedCourseId = '',
  editableCourseIds,
  activeTab,
  onTabChange,
  reloadNonce,
  onReload,
  onOpenWorkflow,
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

  const canCreate = courses.some((c) => editableCourseIds.has(c.id)) || courses.length > 0;
  const questionItems = questionsReq.data?.items || [];

  return (
    <div className="em-bank-shell">
      <BankFolderTreeSidebar
        className="em-tree-desktop"
        bankScope="EXAM_BANK"
        activeTab={subTab}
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
            setSubTab(next as ExamBankSubTab);
            setPage(1);
          }}
          tabs={[
            { id: 'questions', label: 'Ngân hàng câu hỏi' },
            { id: 'blueprints', label: 'Ma trận đề thi' },
            { id: 'paper_sets', label: 'Ngân hàng đề thi' },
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
            canCreate={canCreate}
          />
        ) : subTab === 'blueprints' ? (
          <BlueprintBankTab
            bankScope="EXAM_BANK"
            courses={courses}
            lockedCourseId={lockedCourseId}
            selectedNode={selectedNode}
            editableCourseIds={editableCourseIds}
            reloadNonce={reloadNonce}
            onReload={onReload}
            onOpenMobileTree={() => setMobileTreeOpen(true)}
            onOpenWorkflow={onOpenWorkflow}
            onSavedPaperSet={() => setSubTab('paper_sets')}
          />
        ) : (
          <PaperSetsBankTab
            courses={courses}
            lockedCourseId={lockedCourseId}
            selectedNode={selectedNode}
            editableCourseIds={editableCourseIds}
            reloadNonce={reloadNonce}
            onReload={onReload}
            onOpenMobileTree={() => setMobileTreeOpen(true)}
            onOpenWorkflow={onOpenWorkflow}
          />
        )}
      </div>

      {mobileTreeOpen && (
        <Modal title="Chọn nhánh đề cương" onClose={() => setMobileTreeOpen(false)} width={440}>
          <BankFolderTreeSidebar
            bankScope="EXAM_BANK"
            activeTab={subTab}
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
        onScanDuplicates={(promptText, cid) => {
          const prevQ = drawerQuestion;
          setDrawerQuestion(null);
          onOpenScanDuplicates(promptText, cid, prevQ ? () => setDrawerQuestion(prevQ) : undefined);
        }}
      />

      {deleteTarget && (
        <ConfirmDialog
          title={deleteTarget.asset_code ? `Xóa câu hỏi "${deleteTarget.asset_code}"?` : 'Xóa câu hỏi khảo thí này?'}
          message="Câu hỏi sẽ bị xóa khỏi Kho khảo thí nếu chưa khóa quy trình."
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteQuestionBankItem(deleteTarget.id);
              setDeleteTarget(null);
              toast({ tone: 'info', title: 'Đã xóa câu hỏi khảo thí' });
              onReload();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không xóa được câu hỏi', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </div>
  );
};
