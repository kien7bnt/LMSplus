/**
 * Giao diện Ngân hàng Câu hỏi chuẩn EduMate (dùng chung cho Kho Giảng dạy & Kho Khảo thí)
 * Khớp bố cục mẫu:
 *  - Header: Nút "Hiện đề cương" (khi thu gọn) + Tiêu đề phạm vi + "Nhật ký & Version" + "Xuất / In rà soát câu hỏi" + "Import câu hỏi" + "+ Tạo câu hỏi"
 *  - Thanh thống kê tổng hợp (Tổng câu, Trắc nghiệm, Tự luận, Dễ/TB/Khó/Rất khó, Chính thức/Chờ duyệt)
 *  - Hàng lọc 4 cột (Tìm nội dung | Trạng thái duyệt | Loại câu hỏi | Độ khó) + Định cỡ cho Kho Khảo thí
 *  - Hàng chọn tất cả trang này / chọn toàn bộ tất cả các trang + Thanh thao tác hàng loạt (Chuyển chương/mục, Đổi độ khó, Gửi duyệt, Xóa)
 *  - Danh sách Card câu hỏi tinh gọn: nhấn vào nội dung câu hỏi để mở ngăn kéo Chi tiết, Đáp án & Giải thích; góc phải gồm 3 icon (Quy trình/Lịch sử, Sửa, Xóa).
 */
import React, { useMemo, useState } from 'react';
import {
  AssetWorkflowStatus,
  BankQuestionRow,
  BankScope,
  BankTreeCourse,
  QuestionBankStats,
  QuestionDifficulty,
  QuestionType,
  masterApi,
} from '../../../../api';
import { BankTreeSelectedNode } from '../../../../components/BankFolderTreeSidebar';
import { MathText } from '../../../../components/LatexSupport';
import { MIN_CALIBRATION_REVIEW_RESPONSES, evaluateQuestionCalibration } from './questionCalibration';
import { QuestionBankExportReviewModal } from './QuestionBankExportReviewModal';
import { StudentQuestionMediaList } from '../../../../components/StudentQuestionInputs';
import {
  ActionMenu,
  ActionMenuItem,
  Badge,
  Btn,
  CodeChip,
  ConfirmDialog,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  Field,
  FilterChipBar,
  SearchInput,
  SegmentedControl,
  Loading,
  Modal,
  Pagination,
  StatCard,
  Tone,
  ViewModeToggle,
  errMsg,
  label,
  useToast,
  UiSelect,
} from '../../../../ui';
import { IconChart, IconEdit, IconPlus, IconPrinter, IconTrash, IconUpload } from '../../../../components/Icons';

const TYPE_OPTIONS: Array<{ value: QuestionType | ''; label: string }> = [
  { value: '', label: 'Loại: Tất cả' },
  { value: 'SINGLE_CHOICE', label: 'Trắc nghiệm đơn' },
  { value: 'MULTIPLE_CHOICE', label: 'Nhiều lựa chọn' },
  { value: 'TRUE_FALSE', label: 'Đúng / Sai' },
  { value: 'ORDERING', label: 'Sắp xếp từ / câu' },
  { value: 'QUESTION_GROUP', label: 'Câu hỏi chùm' },
  { value: 'SHORT_ANSWER', label: 'Tự luận' },
  { value: 'MATCHING', label: 'Ghép đôi' },
  { value: 'FILL_BLANK', label: 'Điền khuyết' },
];

const DIFF_OPTIONS: Array<{ value: QuestionDifficulty | ''; label: string }> = [
  { value: '', label: 'Mọi độ khó' },
  { value: 'EASY', label: 'Dễ' },
  { value: 'MEDIUM', label: 'Trung bình' },
  { value: 'HARD', label: 'Khó' },
  { value: 'VERY_HARD', label: 'Rất khó' },
];

const WORKFLOW_OPTIONS: Array<{ value: AssetWorkflowStatus | ''; label: string }> = [
  { value: '', label: 'Trạng thái: Tất cả' },
  { value: 'OFFICIAL', label: 'Chính thức' },
  { value: 'APPROVED', label: 'Đã duyệt (chờ công bố)' },
  { value: 'REVIEW', label: 'Chờ duyệt' },
  { value: 'DRAFT', label: 'Bản nháp' },
];

interface QuestionBankEduMatePanelProps {
  bankScope: BankScope;
  isPersonalOnly?: boolean;
  treeCourses: BankTreeCourse[];
  selectedNode: BankTreeSelectedNode;
  editableCourseIds: Set<string>;
  items: BankQuestionRow[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  error: unknown;
  stats?: QuestionBankStats;
  search: string;
  onSearchChange: (v: string) => void;
  workflowFilter: AssetWorkflowStatus | '';
  onWorkflowFilterChange: (v: AssetWorkflowStatus | '') => void;
  questionTypeFilter: QuestionType | '';
  onQuestionTypeFilterChange: (v: QuestionType | '') => void;
  difficultyFilter: QuestionDifficulty | '';
  onDifficultyFilterChange: (v: QuestionDifficulty | '') => void;
  calibrationFilter?: 'all' | 'calibrated' | 'uncalibrated';
  onCalibrationFilterChange?: (v: 'all' | 'calibrated' | 'uncalibrated') => void;
  onPageChange: (p: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  onRetry: () => void;
  onReloadAll: () => void;
  onOpenMobileTree: () => void;
  onOpenDetailDrawer: (q: BankQuestionRow) => void;
  onOpenWorkflow: (assetId: string) => void;
  onOpenEdit?: (q: BankQuestionRow) => void;
  onDeleteQuestion?: (q: BankQuestionRow) => void;
  onOpenCreate: () => void;
  onOpenImport: () => void;
  canCreate?: boolean;
}

export const QuestionBankEduMatePanel: React.FC<QuestionBankEduMatePanelProps> = ({
  bankScope,
  isPersonalOnly = false,
  treeCourses,
  selectedNode,
  editableCourseIds,
  items,
  total,
  page,
  pageSize,
  loading,
  error,
  stats,
  search,
  onSearchChange,
  workflowFilter,
  onWorkflowFilterChange,
  questionTypeFilter,
  onQuestionTypeFilterChange,
  difficultyFilter,
  onDifficultyFilterChange,
  calibrationFilter = 'all',
  onCalibrationFilterChange,
  onPageChange,
  onPageSizeChange,
  onRetry,
  onReloadAll,
  onOpenMobileTree,
  onOpenDetailDrawer,
  onOpenWorkflow,
  onOpenEdit,
  onDeleteQuestion,
  onOpenCreate,
  onOpenImport,
  canCreate = true,
}) => {
  const toast = useToast();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectingAllPages, setSelectingAllPages] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [calModalOpen, setCalModalOpen] = useState(false);
  const [calLoading, setCalLoading] = useState(false);
  const [calError, setCalError] = useState<unknown>(null);
  const [calItems, setCalItems] = useState<BankQuestionRow[]>([]);
  const [calTotal, setCalTotal] = useState(0);
  const [calView, setCalView] = useState<'all' | 'change' | 'fit'>('all');

  // Move curriculum modal state
  const [moveTargets, setMoveTargets] = useState<BankQuestionRow[] | null>(null);
  const [moveTopicId, setMoveTopicId] = useState('');
  const [moveChapterId, setMoveChapterId] = useState('');
  const [moveLessonId, setMoveLessonId] = useState('');
  const [moving, setMoving] = useState(false);

  const activeCourseId = selectedNode.level !== 'ALL' ? selectedNode.courseId : '';
  const activeTopicId =
    selectedNode.level === 'TOPIC' || selectedNode.level === 'CHAPTER' || selectedNode.level === 'LESSON'
      ? selectedNode.topicId || ''
      : '';
  const activeChapterId =
    selectedNode.level === 'CHAPTER' || selectedNode.level === 'LESSON' ? selectedNode.chapterId : '';
  const activeLessonId = selectedNode.level === 'LESSON' ? selectedNode.lessonId : '';

  const scopeHeading = useMemo(() => {
    if (selectedNode.level === 'ALL') {
      return bankScope === 'EXAM_BANK'
        ? 'Tất cả câu hỏi Kho khảo thí'
        : 'Tất cả câu hỏi Kho giảng dạy';
    }
    if (selectedNode.level === 'COURSE') {
      return `Tất cả câu hỏi môn ${selectedNode.title}`;
    }
    return selectedNode.title;
  }, [selectedNode, bankScope]);

  const effectiveStats = useMemo(() => {
    if (stats) return stats;
    return {
      total_count: total,
      mcq_count: items.filter((q) => q.question_type !== 'SHORT_ANSWER').length,
      essay_count: items.filter((q) => q.question_type === 'SHORT_ANSWER').length,
      easy_count: items.filter((q) => q.difficulty === 'EASY').length,
      medium_count: items.filter((q) => q.difficulty === 'MEDIUM').length,
      hard_count: items.filter((q) => q.difficulty === 'HARD').length,
      very_hard_count: items.filter((q) => q.difficulty === 'VERY_HARD').length,
      official_count: items.filter((q) => (q.workflow_status || 'OFFICIAL') === 'OFFICIAL').length,
      approved_count: items.filter((q) => q.workflow_status === 'APPROVED').length,
      review_count: items.filter((q) => q.workflow_status === 'REVIEW').length,
      draft_count: items.filter((q) => q.workflow_status === 'DRAFT').length,
    };
  }, [stats, total, items]);

  const allPageSelected = items.length > 0 && items.every((q) => selectedIds.has(q.id));
  const allFilteredSelected = total > 0 && selectedIds.size >= total;

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectCurrentPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        items.forEach((q) => next.delete(q.id));
      } else {
        items.forEach((q) => next.add(q.id));
      }
      return next;
    });
  };

  const toggleSelectAllPages = async () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
      return;
    }
    if (total <= items.length) {
      setSelectedIds(new Set(items.map((q) => q.id)));
      return;
    }
    setSelectingAllPages(true);
    try {
      const res = await masterApi.listQuestionBank({
        bank_scope: bankScope,
        course_id: activeCourseId || undefined,
        topic_id: activeTopicId || undefined,
        chapter_id: activeChapterId || undefined,
        lesson_id: activeLessonId || undefined,
        question_type: questionTypeFilter || undefined,
        difficulty: difficultyFilter || undefined,
        workflow_status: workflowFilter || undefined,
        calibration_status: calibrationFilter,
        q: search || undefined,
        page: 1,
        page_size: 200,
      });
      const ids = new Set(res.items.map((q) => q.id));
      setSelectedIds(ids);
      toast({ title: `Đã chọn ${ids.size} câu hỏi`, tone: 'info' });
    } catch (e) {
      toast({ title: 'Không thể chọn toàn bộ trang', detail: errMsg(e), tone: 'error' });
    } finally {
      setSelectingAllPages(false);
    }
  };

  const runBulkAction = async (action: 'delete' | 'submit_review' | 'approve') => {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      const res = await masterApi.bulkActionQuestions({
        ids: [...selectedIds],
        action,
      });
      const actionDoneLabel =
        action === 'approve'
          ? 'Đã duyệt'
          : action === 'submit_review'
            ? 'Đã chuyển sang Sẵn sàng'
            : 'Đã xóa';
      const skippedMsg = res.skipped.length > 0 ? ` (bỏ qua ${res.skipped.length} câu)` : '';
      toast({
        title: `${actionDoneLabel} ${res.affected_count} câu hỏi${skippedMsg}`,
        detail: res.skipped.length > 0 ? res.skipped[0]?.reason : undefined,
        tone: res.affected_count > 0 ? 'success' : 'info',
      });
      setSelectedIds(new Set());
      onReloadAll();
    } catch (e) {
      toast({ title: 'Thao tác hàng loạt thất bại', detail: errMsg(e), tone: 'error' });
    } finally {
      setBulkBusy(false);
    }
  };

  const openMoveCurriculum = (targets: BankQuestionRow[]) => {
    if (targets.length === 0) return;
    const first = targets[0];
    setMoveTargets(targets);
    setMoveTopicId(first.topic_id || '');
    setMoveChapterId(first.chapter_id || '');
    setMoveLessonId(first.lesson_id || '');
  };

  const moveCourseTree = useMemo(() => {
    if (!moveTargets || moveTargets.length === 0) return null;
    return treeCourses.find((c) => c.id === moveTargets[0].course_id) || null;
  }, [moveTargets, treeCourses]);

  const moveChapters = useMemo(() => {
    if (!moveCourseTree) return [];
    const list: Array<{ id: string; title: string; topicId: string; lessons: Array<{ id: string; title: string }> }> = [];
    for (const tp of moveCourseTree.topics) {
      if (moveTopicId && tp.id !== moveTopicId) continue;
      for (const ch of tp.chapters) {
        list.push({
          id: ch.id,
          title: moveTopicId ? ch.title : `${tp.title} › ${ch.title}`,
          topicId: tp.id,
          lessons: ch.lessons.map((l) => ({ id: l.id, title: l.title })),
        });
      }
    }
    return list;
  }, [moveCourseTree, moveTopicId]);

  const moveLessons = useMemo(() => {
    if (!moveChapterId) return [];
    const ch = moveChapters.find((c) => c.id === moveChapterId);
    return ch?.lessons || [];
  }, [moveChapters, moveChapterId]);

  const submitMoveCurriculum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTargets || moveTargets.length === 0) return;
    setMoving(true);
    try {
      const res = await masterApi.bulkActionQuestions({
        ids: moveTargets.map((q) => q.id),
        action: 'move_curriculum',
        topic_id: moveTopicId || null,
        chapter_id: moveChapterId || null,
        lesson_id: moveLessonId || null,
      });
      toast({
        title: `Đã chuyển ${res.affected_count} câu hỏi sang chương/mục mới`,
        detail: res.skipped.length > 0 ? res.skipped[0].reason : undefined,
        tone: res.affected_count > 0 ? 'success' : 'error',
      });
      setMoveTargets(null);
      setSelectedIds(new Set());
      onReloadAll();
    } catch (err) {
      toast({ title: 'Không chuyển được chương/mục', detail: errMsg(err), tone: 'error' });
    } finally {
      setMoving(false);
    }
  };

  const selectedQuestionObjects = useMemo(
    () => items.filter((q) => selectedIds.has(q.id)),
    [items, selectedIds]
  );

  const hasDraftSelected = useMemo(
    () =>
      selectedQuestionObjects.some((q) => ['DRAFT', 'REJECTED'].includes(q.workflow_status || 'DRAFT')) ||
      (allFilteredSelected && effectiveStats.draft_count > 0),
    [selectedQuestionObjects, allFilteredSelected, effectiveStats.draft_count]
  );

  const hasSubmittedSelected = useMemo(
    () =>
      selectedQuestionObjects.some((q) => ['REVIEW', 'APPROVED'].includes(q.workflow_status || 'DRAFT')) ||
      (allFilteredSelected && (effectiveStats.review_count > 0 || effectiveStats.approved_count > 0)),
    [selectedQuestionObjects, allFilteredSelected, effectiveStats.review_count, effectiveStats.approved_count]
  );

  const showInlineCalibration =
    bankScope === 'EXAM_BANK' && Boolean(onCalibrationFilterChange);

  const calibrationSelectEl = onCalibrationFilterChange ? (
    <UiSelect
      className="t-input"
      aria-label="Lọc theo trạng thái định cỡ"
      value={calibrationFilter}
      onChange={(e) => {
        onCalibrationFilterChange(e.target.value as 'all' | 'calibrated' | 'uncalibrated');
        onPageChange(1);
      }}
    >
      <option value="all">Định cỡ: Tất cả</option>
      <option value="calibrated">Đã có lượt làm bài thực tế</option>
      <option value="uncalibrated">Chưa có lượt làm bài</option>
    </UiSelect>
  ) : null;

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (search.trim()) {
      chips.push({ key: 'q', label: 'Từ khóa', valueLabel: search.trim(), onRemove: () => { onSearchChange(''); onPageChange(1); } });
    }
    if (workflowFilter) {
      const wfOpt = WORKFLOW_OPTIONS.find((o) => o.value === workflowFilter);
      chips.push({ key: 'wf', label: 'Quy trình', valueLabel: wfOpt?.label || workflowFilter, onRemove: () => { onWorkflowFilterChange(''); onPageChange(1); } });
    }
    if (questionTypeFilter) {
      const tOpt = TYPE_OPTIONS.find((o) => o.value === questionTypeFilter);
      chips.push({ key: 'type', label: 'Loại câu hỏi', valueLabel: tOpt?.label || questionTypeFilter, onRemove: () => { onQuestionTypeFilterChange(''); onPageChange(1); } });
    }
    if (difficultyFilter) {
      const dOpt = DIFF_OPTIONS.find((o) => o.value === difficultyFilter);
      chips.push({ key: 'diff', label: 'Độ khó', valueLabel: dOpt?.label || difficultyFilter, onRemove: () => { onDifficultyFilterChange(''); onPageChange(1); } });
    }
    if (calibrationFilter !== 'all' && onCalibrationFilterChange) {
      chips.push({
        key: 'cal',
        label: 'Định cỡ',
        valueLabel: calibrationFilter === 'calibrated' ? 'Đã có lượt làm bài' : 'Chưa có lượt làm bài',
        onRemove: () => { onCalibrationFilterChange('all'); onPageChange(1); },
      });
    }
    return chips;
  }, [search, workflowFilter, questionTypeFilter, difficultyFilter, calibrationFilter, onSearchChange, onWorkflowFilterChange, onQuestionTypeFilterChange, onDifficultyFilterChange, onCalibrationFilterChange, onPageChange]);

  const resetAllFilters = () => {
    onSearchChange('');
    onWorkflowFilterChange('');
    onQuestionTypeFilterChange('');
    onDifficultyFilterChange('');
    if (onCalibrationFilterChange) onCalibrationFilterChange('all');
    onPageChange(1);
  };

  const loadCalibrationReview = async () => {
    setCalLoading(true);
    setCalError(null);
    try {
      const res = await masterApi.listQuestionBank({
        bank_scope: bankScope,
        course_id: activeCourseId || undefined,
        topic_id: activeTopicId || undefined,
        chapter_id: activeChapterId || undefined,
        lesson_id: activeLessonId || undefined,
        question_type: questionTypeFilter || undefined,
        difficulty: difficultyFilter || undefined,
        workflow_status: workflowFilter || undefined,
        q: search || undefined,
        min_responses: MIN_CALIBRATION_REVIEW_RESPONSES,
        page: 1,
        page_size: 200,
      });
      setCalItems(res.items || []);
      setCalTotal(Number(res.total || res.items?.length || 0));
    } catch (e) {
      setCalError(e);
    } finally {
      setCalLoading(false);
    }
  };

  const openCalibrationReview = () => {
    setCalView('all');
    setCalModalOpen(true);
    void loadCalibrationReview();
  };

  const calEvaluated = useMemo(() => {
    return calItems
      .map((item) => ({
        item,
        assessment: evaluateQuestionCalibration({
          difficulty: item.difficulty,
          responseCount: item.response_count,
          correctCount: item.correct_count,
          actualDifficulty: item.actual_difficulty,
        }),
      }))
      .sort((a, b) => {
        if (a.assessment.shouldChange !== b.assessment.shouldChange) {
          return a.assessment.shouldChange ? -1 : 1;
        }
        return b.assessment.responseCount - a.assessment.responseCount;
      });
  }, [calItems]);

  const calSummary = useMemo(() => {
    let changeCount = 0;
    let easierCount = 0;
    let harderCount = 0;
    let fitCount = 0;
    for (const row of calEvaluated) {
      if (row.assessment.fitDirection === 'EASIER') {
        changeCount += 1;
        easierCount += 1;
      } else if (row.assessment.fitDirection === 'HARDER') {
        changeCount += 1;
        harderCount += 1;
      } else if (row.assessment.fitDirection === 'FIT') {
        fitCount += 1;
      }
    }
    return { total: calEvaluated.length, changeCount, easierCount, harderCount, fitCount };
  }, [calEvaluated]);

  const calFiltered = useMemo(() => {
    if (calView === 'change') return calEvaluated.filter((r) => r.assessment.shouldChange);
    if (calView === 'fit') return calEvaluated.filter((r) => r.assessment.fitDirection === 'FIT');
    return calEvaluated;
  }, [calEvaluated, calView]);

  const hasActiveFilters = activeFilterChips.length > 0;

  const headerMoreItems = useMemo<ActionMenuItem[]>(() => {
    const out: ActionMenuItem[] = [];
    if (onCalibrationFilterChange) {
      out.push({
        id: 'calibration',
        label: `Đánh giá định cỡ (≥${MIN_CALIBRATION_REVIEW_RESPONSES} lượt)`,
        icon: <IconChart size={14} />,
        onClick: openCalibrationReview,
      });
    }
    out.push({
      id: 'export',
      label: 'Xuất / In rà soát câu hỏi',
      icon: <IconPrinter size={14} />,
      onClick: () => setExportOpen(true),
    });
    return out;
  }, [onCalibrationFilterChange]);

  const officialPct =
    effectiveStats.total_count > 0
      ? Math.round((effectiveStats.official_count / effectiveStats.total_count) * 100)
      : 0;
  const pendingReviewCount = effectiveStats.review_count + effectiveStats.approved_count;

  return (
    <div className="em-qb-main-card">
      {/* 1. Header ngữ cảnh + 1 CTA chính, 1 phụ & menu thao tác khác */}
      <div className="em-qb-header">
        <div className="em-qb-header__title-wrap">
          <Btn small variant="secondary" className="em-mobile-tree-btn" onClick={onOpenMobileTree}>
            Đề cương ({selectedNode.level === 'ALL' ? 'Tất cả' : selectedNode.title})
          </Btn>
          <div style={{ minWidth: 0 }}>
            <h2 className="em-qb-heading">{scopeHeading}</h2>
            <p className="em-qb-subheading tabular-nums">
              {loading && items.length === 0
                ? 'Đang tải danh sách câu hỏi…'
                : `${effectiveStats.total_count} câu hỏi · ${effectiveStats.mcq_count} trắc nghiệm, ${effectiveStats.essay_count} tự luận`}
            </p>
          </div>
        </div>

        <div className="em-qb-toolbar-actions">
          <Btn
            small
            variant="secondary"
            disabled={!canCreate}
            onClick={onOpenImport}
            icon={<IconUpload size={14} />}
            title={!canCreate ? 'Chưa có môn học / bài học nào có quyền biên tập' : 'Import hàng loạt câu hỏi'}
          >
            Import
          </Btn>
          <Btn
            small
            variant="primary"
            disabled={!canCreate}
            onClick={onOpenCreate}
            icon={<IconPlus size={14} />}
            title={!canCreate ? 'Chưa có môn học / bài học nào có quyền biên tập' : 'Tạo câu hỏi mới'}
          >
            Tạo câu hỏi
          </Btn>
          <ActionMenu items={headerMoreItems} label="Tiện ích ngân hàng câu hỏi" />
        </div>
      </div>

      {/* 2. KPI Strip phẳng 4 ô đồng bộ toàn hệ thống */}
      <div className="t-stats em-qb-kpi-grid" aria-label="Thống kê nhanh ngân hàng câu hỏi">
        <StatCard
          label="Tổng câu hỏi"
          value={effectiveStats.total_count}
          hint={`${effectiveStats.mcq_count} trắc nghiệm · ${effectiveStats.essay_count} tự luận`}
          icon={<ContentTypeSymbol kind="bank" size="sm" />}
        />
        <StatCard
          label={isPersonalOnly ? 'Sẵn sàng sử dụng' : 'Chính thức'}
          value={effectiveStats.official_count}
          hint={effectiveStats.total_count > 0 ? `${officialPct}% sẵn sàng sử dụng` : 'Chưa có câu hỏi sẵn sàng'}
          tone={effectiveStats.official_count > 0 ? 'success' : 'default'}
          icon={<ContentTypeSymbol kind="quiz" size="sm" />}
        />
        {isPersonalOnly ? (
          <StatCard
            label="Bản nháp"
            value={effectiveStats.draft_count}
            hint={effectiveStats.draft_count > 0 ? 'Chưa đánh dấu sẵn sàng' : 'Không có bản nháp'}
            icon={<ContentTypeSymbol kind="lesson" size="sm" />}
          />
        ) : (
          <StatCard
            label="Chờ duyệt & nháp"
            value={pendingReviewCount + effectiveStats.draft_count}
            hint={`${pendingReviewCount} chờ duyệt · ${effectiveStats.draft_count} bản nháp`}
            tone={pendingReviewCount > 0 ? 'warning' : 'default'}
            icon={<ContentTypeSymbol kind="lesson" size="sm" />}
          />
        )}
        <StatCard
          label="Phân bố độ khó"
          value={
            <span className="em-qb-diff-summary tabular-nums">
              <span title="Dễ">
                <span className="em-stat-dot" data-tone="easy" aria-hidden="true" />
                {effectiveStats.easy_count}
              </span>
              <span title="Trung bình">
                <span className="em-stat-dot" data-tone="medium" aria-hidden="true" />
                {effectiveStats.medium_count}
              </span>
              <span title="Khó">
                <span className="em-stat-dot" data-tone="hard" aria-hidden="true" />
                {effectiveStats.hard_count}
              </span>
              <span title="Rất khó">
                <span className="em-stat-dot" data-tone="vhard" aria-hidden="true" />
                {effectiveStats.very_hard_count}
              </span>
            </span>
          }
          hint="Dễ · TB · Khó · Rất khó"
          icon={<ContentTypeSymbol kind="assignment" size="sm" />}
        />
      </div>

      {/* 3. SegmentedControl trạng thái (1 click) + Hàng lọc & chuyển chế độ xem */}
      <div className="em-qb-filter-stack">
        <div className="em-qb-status-row">
          <SegmentedControl<AssetWorkflowStatus | ''>
            ariaLabel="Lọc theo trạng thái câu hỏi"
            value={workflowFilter}
            onChange={(val) => {
              onWorkflowFilterChange(val);
              onPageChange(1);
            }}
            options={
              isPersonalOnly
                ? [
                    { value: '', label: 'Tất cả', count: effectiveStats.total_count },
                    { value: 'OFFICIAL', label: 'Sẵn sàng', count: effectiveStats.official_count },
                    { value: 'DRAFT', label: 'Nháp', count: effectiveStats.draft_count },
                  ]
                : [
                    { value: '', label: 'Tất cả', count: effectiveStats.total_count },
                    { value: 'OFFICIAL', label: 'Chính thức', count: effectiveStats.official_count },
                    { value: 'REVIEW', label: 'Chờ duyệt', count: effectiveStats.review_count },
                    ...(effectiveStats.approved_count > 0
                      ? [{ value: 'APPROVED' as AssetWorkflowStatus, label: 'Đã duyệt', count: effectiveStats.approved_count }]
                      : []),
                    { value: 'DRAFT', label: 'Nháp', count: effectiveStats.draft_count },
                  ]
            }
          />
          <ViewModeToggle mode={viewMode} onChange={setViewMode} />
        </div>

        <div className="trn-toolbar-row trn-toolbar-row--flush">
          <div className={showInlineCalibration ? 'em-qb-filters-4' : 'em-qb-filters-3'}>
            <SearchInput
              value={search}
              onChange={(v) => {
                onSearchChange(v);
                onPageChange(1);
              }}
              placeholder="Tìm nội dung, mã câu hỏi, thẻ…"
              label="Tìm nội dung câu hỏi"
            />

            <UiSelect
              className="t-input"
              aria-label="Lọc theo loại câu hỏi"
              value={questionTypeFilter}
              onChange={(e) => {
                onQuestionTypeFilterChange(e.target.value as QuestionType | '');
                onPageChange(1);
              }}
            >
              {TYPE_OPTIONS.map((o) => (
                <option key={o.value || 'ALL'} value={o.value}>{o.label}</option>
              ))}
            </UiSelect>

            <UiSelect
              className="t-input"
              aria-label="Lọc theo độ khó"
              value={difficultyFilter}
              onChange={(e) => {
                onDifficultyFilterChange(e.target.value as QuestionDifficulty | '');
                onPageChange(1);
              }}
            >
              {DIFF_OPTIONS.map((o) => (
                <option key={o.value || 'ALL'} value={o.value}>{o.label}</option>
              ))}
            </UiSelect>
            {showInlineCalibration && calibrationSelectEl}
          </div>
          <FilterChipBar
            inline
            chips={activeFilterChips}
            onResetAll={resetAllFilters}
          />
        </div>
      </div>

      {/* 4. Thanh chọn hàng loạt */}
      {items.length > 0 && (
        <div className={`em-select-bar${selectedIds.size > 0 ? ' has-selection' : ''}`}>
          <div className="em-select-bar__checks">
            <label className="em-check-label">
              <input
                type="checkbox"
                checked={allPageSelected}
                onChange={toggleSelectCurrentPage}
              />
              <span>Chọn tất cả trang này ({items.length})</span>
            </label>
            <label className="em-check-label">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                disabled={selectingAllPages}
                onChange={toggleSelectAllPages}
              />
              <span>
                {selectingAllPages ? 'Đang chọn…' : `Chọn toàn bộ tất cả các trang (${total} câu)`}
              </span>
            </label>
          </div>

          {selectedIds.size > 0 && (
            <div className="em-select-bar__actions">
              <span className="em-select-bar__count tabular-nums">
                Đã chọn <strong>{selectedIds.size}</strong>
              </span>
              <Btn small variant="secondary" onClick={() => openMoveCurriculum(selectedQuestionObjects)}>
                Chuyển chương/mục
              </Btn>
              {hasDraftSelected && (
                <Btn small variant="primary" loading={bulkBusy} onClick={() => runBulkAction('approve')}>
                  Đánh dấu sẵn sàng
                </Btn>
              )}
              <Btn small variant="danger" loading={bulkBusy} onClick={() => setConfirmBulkDelete(true)}>
                Xóa đã chọn
              </Btn>
              <Btn small variant="secondary" onClick={() => setSelectedIds(new Set())}>
                Bỏ chọn
              </Btn>
            </div>
          )}
        </div>
      )}

      {/* 5. Danh sách thẻ / bảng gọn câu hỏi */}
      {loading && items.length === 0 && <Loading rows={4} />}
      {Boolean(error) && <ErrorState error={error} onRetry={onRetry} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState
          title={hasActiveFilters ? 'Không tìm thấy câu hỏi khớp bộ lọc' : 'Chưa có câu hỏi nào trong phạm vi này'}
          text={
            hasActiveFilters
              ? 'Thử đổi từ khóa, độ khó hoặc trạng thái duyệt để xem thêm kết quả.'
              : !canCreate
                ? 'Bạn chưa có môn học hoặc bài học nào có quyền biên tập trong kho này.'
                : bankScope === 'EXAM_BANK'
                  ? 'Nhấn "Tạo câu hỏi" hoặc "Import" để bổ sung câu hỏi cho Kho khảo thí.'
                  : 'Chọn bài học ở cây Đề cương hoặc nhấn "Tạo câu hỏi" / "Import" để thêm mới.'
          }
          action={
            hasActiveFilters ? (
              <Btn small variant="secondary" onClick={resetAllFilters}>
                Xóa bộ lọc
              </Btn>
            ) : canCreate ? (
              <div className="t-actions" style={{ justifyContent: 'center' }}>
                <Btn small variant="primary" onClick={onOpenCreate} icon={<IconPlus size={14} />}>
                  Tạo câu hỏi ngay
                </Btn>
                <Btn small variant="secondary" onClick={onOpenImport}>
                  Import câu hỏi
                </Btn>
              </div>
            ) : undefined
          }
        />
      )}

      {!error && items.length > 0 && viewMode === 'table' && (
        <div className={`em-qb-table-shell${loading ? ' em-refreshing' : ''}`}>
          <div className="t-table-wrap">
            <table className="t-table em-qb-table">
              <thead>
                <tr>
                  <th style={{ width: 40 }}>
                    <input
                      type="checkbox"
                      checked={allPageSelected}
                      onChange={toggleSelectCurrentPage}
                      aria-label="Chọn tất cả trang này"
                    />
                  </th>
                  <th>Câu hỏi</th>
                  <th style={{ width: 140 }}>Loại</th>
                  <th style={{ width: 108 }}>Độ khó</th>
                  <th style={{ width: 76, textAlign: 'right' }}>Điểm</th>
                  <th style={{ width: 120 }}>Trạng thái</th>
                  <th style={{ width: 64, textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const checked = selectedIds.has(item.id);
                  const canEditItem = Boolean(item.course_id && editableCourseIds.has(item.course_id));
                  const plainPrompt = (
                    item.question_type === 'FILL_BLANK'
                      ? item.prompt.replace(/\[([^\]]+)\]/g, ' [ ___ ] ')
                      : item.prompt
                  )
                    .replace(/\s+/g, ' ')
                    .trim();
                  const rowMenuItems: ActionMenuItem[] = [];
                  if (item.asset_id && !isPersonalOnly) {
                    rowMenuItems.push({
                      id: 'workflow',
                      label: (item.workflow_status || 'DRAFT') !== 'OFFICIAL' ? 'Quy trình duyệt' : 'Lịch sử & phiên bản',
                      onClick: () => onOpenWorkflow(item.asset_id!),
                    });
                  }
                  if (canEditItem && onOpenEdit) {
                    rowMenuItems.push({
                      id: 'edit',
                      label: 'Chỉnh sửa câu hỏi',
                      icon: <IconEdit size={14} />,
                      onClick: () => onOpenEdit(item),
                    });
                  }
                  if (canEditItem && onDeleteQuestion) {
                    rowMenuItems.push({
                      id: 'delete',
                      label: 'Xóa câu hỏi',
                      icon: <IconTrash size={14} />,
                      tone: 'danger',
                      onClick: () => onDeleteQuestion(item),
                    });
                  }
                  return (
                    <tr key={item.id} className={checked ? 'is-selected' : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectOne(item.id)}
                          aria-label={item.asset_code ? `Chọn câu hỏi ${item.asset_code}` : 'Chọn câu hỏi'}
                        />
                      </td>
                      <td>
                        <div className="em-qb-table__stem-cell">
                          <button
                            type="button"
                            className="em-qb-table__link"
                            onClick={() => onOpenDetailDrawer(item)}
                            title={plainPrompt}
                          >
                            {plainPrompt.length > 130 ? `${plainPrompt.slice(0, 130)}…` : plainPrompt}
                          </button>
                          <div className="em-qb-table__meta">
                            {item.asset_code && <CodeChip>{item.asset_code}</CodeChip>}
                            {(item.course_code || item.lesson_title) && (
                              <span className="em-qb-meta-text">
                                {[item.course_code, item.lesson_title].filter(Boolean).join(' · ')}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="em-qbadge em-qbadge--type">
                          {label('questionType', item.question_type)}
                        </span>
                      </td>
                      <td>
                        <span className="em-qbadge em-qbadge--diff" data-level={item.difficulty || 'MEDIUM'}>
                          {label('difficulty', item.difficulty || 'MEDIUM')}
                        </span>
                      </td>
                      <td className="tabular-nums" style={{ textAlign: 'right', fontWeight: 600 }}>
                        {item.points}
                      </td>
                      <td>
                        {isPersonalOnly ? (
                          <Tone tone={(item.workflow_status || 'OFFICIAL') === 'DRAFT' ? 'neutral' : 'success'}>
                            {(item.workflow_status || 'OFFICIAL') === 'DRAFT' ? 'Bản nháp' : 'Sẵn sàng'}
                          </Tone>
                        ) : (
                          <Badge kind="assetWorkflow" value={item.workflow_status || 'DRAFT'} />
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <ActionMenu items={rowMenuItems} label="Thao tác câu hỏi" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            itemLabel="câu hỏi"
            alwaysShow
            plain
            onChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
          />
        </div>
      )}

      {!error && items.length > 0 && viewMode === 'grid' && (
        <div className={`em-qcard-list${loading ? ' em-refreshing' : ''}`}>
          {items.map((item) => {
            const checked = selectedIds.has(item.id);
            const canEditItem = Boolean(item.course_id && editableCourseIds.has(item.course_id));
            const calEval = evaluateQuestionCalibration({
              difficulty: item.difficulty,
              responseCount: item.response_count,
              correctCount: item.correct_count,
              actualDifficulty: item.actual_difficulty,
            });
            const isNeedsReview = (item.workflow_status || 'DRAFT') !== 'OFFICIAL';

            return (
              <article
                key={item.id}
                className={`em-qcard edu-card-hover ${checked ? 'is-selected' : ''}`}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button, input, a, audio, video, label')) return;
                  onOpenDetailDrawer(item);
                }}
              >
                <div className="em-qcard-top">
                  <div className="em-qcard-badges">
                    <input
                      type="checkbox"
                      className="em-qcard-checkbox"
                      checked={checked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelectOne(item.id)}
                      aria-label={item.asset_code ? `Chọn câu hỏi ${item.asset_code}` : 'Chọn câu hỏi'}
                    />
                    {item.asset_code && <CodeChip>{item.asset_code}</CodeChip>}
                    {isPersonalOnly ? (
                      <Tone tone={(item.workflow_status || 'OFFICIAL') === 'DRAFT' ? 'neutral' : 'success'}>
                        {(item.workflow_status || 'OFFICIAL') === 'DRAFT' ? 'Bản nháp' : 'Sẵn sàng'}
                      </Tone>
                    ) : (
                      <Badge kind="assetWorkflow" value={item.workflow_status || 'DRAFT'} />
                    )}
                    <span className="em-qbadge em-qbadge--type">
                      {label('questionType', item.question_type)}
                    </span>
                    <span className="em-qbadge em-qbadge--diff" data-level={item.difficulty || 'MEDIUM'}>
                      {label('difficulty', item.difficulty || 'MEDIUM')}
                    </span>
                    <span className="em-qbadge em-qbadge--points tabular-nums">
                      {item.points} điểm
                    </span>
                    {calEval.responseCount > 0 && calEval.correctRatePct !== null && (
                      <Tone tone={calEval.tone === 'warning' ? 'warning' : calEval.tone === 'success' ? 'success' : 'neutral'}>
                        {calEval.responseCount} lượt · Đúng {calEval.correctRatePct}%
                      </Tone>
                    )}
                  </div>

                  <div className="em-qcard-actions" onClick={(e) => e.stopPropagation()}>
                    {item.asset_id && !isPersonalOnly && (
                      <button
                        type="button"
                        className={`em-qact-icon${isNeedsReview ? ' em-qact-btn--pending' : ''}`}
                        onClick={() => onOpenWorkflow(item.asset_id!)}
                        title={isNeedsReview ? 'Quy trình duyệt & Công bố chính thức' : 'Lịch sử duyệt & Phiên bản'}
                        aria-label={isNeedsReview ? 'Quy trình duyệt và công bố chính thức' : 'Lịch sử duyệt và phiên bản'}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 7v5l3 2" />
                        </svg>
                      </button>
                    )}
                    {canEditItem && onOpenEdit && (
                      <button
                        type="button"
                        className="em-qact-icon"
                        onClick={() => onOpenEdit(item)}
                        title="Chỉnh sửa câu hỏi"
                        aria-label="Chỉnh sửa câu hỏi"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                          <path d="M12 20h9" />
                          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                        </svg>
                      </button>
                    )}
                    {canEditItem && onDeleteQuestion && (
                      <button
                        type="button"
                        className="em-qact-icon em-qact-icon--danger"
                        onClick={() => onDeleteQuestion(item)}
                        title="Xóa câu hỏi"
                        aria-label="Xóa câu hỏi"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                          <path d="M3 6h18" />
                          <path d="M8 6V4h8v2" />
                          <path d="M19 6l-1 14H6L5 6" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>

                <div
                  className="em-qcard-stem"
                  role="button"
                  tabIndex={0}
                  title="Nhấn để xem chi tiết, đáp án và giải thích"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenDetailDrawer(item);
                    }
                  }}
                >
                  {item.question_type === 'QUESTION_GROUP' && item.group_title && (
                    <div className="t-small" style={{ fontWeight: 700, marginBottom: 4, color: 'var(--brand-ink)' }}>
                      {item.group_title} ({Array.isArray(item.child_questions) ? item.child_questions.length : Number(item.answer_key?.child_count || 0)} câu con)
                    </div>
                  )}
                  <MathText
                    text={
                      item.question_type === 'FILL_BLANK'
                        ? item.prompt.replace(/\[([^\]]+)\]/g, ' [ ___ ] ')
                        : item.prompt
                    }
                  />
                  <StudentQuestionMediaList q={item} compact style={{ marginTop: 8 }} />
                </div>

                {(item.course_code || item.lesson_title || (item.tags && item.tags.length > 0)) && (
                  <div className="em-qb-card-foot">
                    <span className="em-qb-meta-text">
                      {[item.course_code, item.chapter_title, item.lesson_title].filter(Boolean).join(' › ')}
                    </span>
                    {Array.isArray(item.tags) && item.tags.length > 0 && (
                      <div className="em-qb-tags">
                        {item.tags.slice(0, 3).map((tag) => (
                          <span key={tag} className="em-qb-tag">#{tag}</span>
                        ))}
                        {item.tags.length > 3 && (
                          <span className="em-qb-tag">+{item.tags.length - 3}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            itemLabel="câu hỏi"
            alwaysShow
            plain
            onChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
          />
        </div>
      )}

      {/* Modal Đánh giá định cỡ câu hỏi (>= 50 lượt làm bài) */}
      {calModalOpen && (
        <Modal
          width={920}
          onClose={() => setCalModalOpen(false)}
          titleBadge={<Badge kind="bankScope" value={bankScope} />}
          title={`Đánh giá định cỡ câu hỏi (≥ ${MIN_CALIBRATION_REVIEW_RESPONSES} lượt làm bài)`}
          footer={
            <div className="t-actions" style={{ justifyContent: 'space-between', width: '100%', flexWrap: 'wrap', gap: 8 }}>
              <span className="t-small" style={{ color: 'var(--text-muted)' }}>
                Kết quả chỉ mang tính tham khảo đánh giá; hệ thống không tự thay đổi nhãn độ khó ban đầu.
              </span>
              <div className="t-actions">
                <Btn variant="secondary" small onClick={() => void loadCalibrationReview()} disabled={calLoading}>
                  Tải lại
                </Btn>
                <Btn variant="primary" small onClick={() => setCalModalOpen(false)}>
                  Đóng
                </Btn>
              </div>
            </div>
          }
        >
          {calLoading && <Loading label={`Đang tổng hợp câu hỏi có ≥ ${MIN_CALIBRATION_REVIEW_RESPONSES} lượt làm bài…`} />}
          {!calLoading && Boolean(calError) && (
            <ErrorState
              error={calError}
              onRetry={() => void loadCalibrationReview()}
            />
          )}
          {!calLoading && !calError && calEvaluated.length === 0 && (
            <EmptyState
              title={`Chưa có câu hỏi đạt tối thiểu ${MIN_CALIBRATION_REVIEW_RESPONSES} lượt làm bài`}
              text={`Không tìm thấy câu hỏi nào trong phạm vi "${scopeHeading}" (và bộ lọc hiện tại) đạt ≥ ${MIN_CALIBRATION_REVIEW_RESPONSES} lượt làm bài.`}
            />
          )}
          {!calLoading && !calError && calEvaluated.length > 0 && (
            <div className="t-stack" style={{ gap: 14 }}>
              <div className="em-stats-strip" aria-label="Tổng hợp đánh giá định cỡ">
                <div className="em-stats-group em-stats-group--summary">
                  <span className="em-stat-item">
                    <span>Đủ ≥{MIN_CALIBRATION_REVIEW_RESPONSES} lượt</span>
                    <strong className="tabular-nums">{calSummary.total}</strong>
                  </span>
                </div>
                <span className="em-stats-divider" aria-hidden="true" />
                <div className="em-stats-group">
                  <span className={`em-stat-item${calSummary.changeCount === 0 ? ' is-zero' : ''}`}>
                    <span className="em-stat-dot" data-tone="review" aria-hidden="true" />
                    <span>Nên xem xét đổi mức</span>
                    <strong className="tabular-nums">{calSummary.changeCount}</strong>
                  </span>
                  <span className={`em-stat-item${calSummary.easierCount === 0 ? ' is-zero' : ''}`}>
                    <span>Dễ hơn nhãn gốc</span>
                    <strong className="tabular-nums">{calSummary.easierCount}</strong>
                  </span>
                  <span className={`em-stat-item${calSummary.harderCount === 0 ? ' is-zero' : ''}`}>
                    <span>Khó hơn nhãn gốc</span>
                    <strong className="tabular-nums">{calSummary.harderCount}</strong>
                  </span>
                </div>
                <span className="em-stats-divider" aria-hidden="true" />
                <div className="em-stats-group">
                  <span className={`em-stat-item${calSummary.fitCount === 0 ? ' is-zero' : ''}`}>
                    <span className="em-stat-dot" data-tone="official" aria-hidden="true" />
                    <span>Giữ nguyên nhãn</span>
                    <strong className="tabular-nums">{calSummary.fitCount}</strong>
                  </span>
                </div>
              </div>

              <div className="t-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <SegmentedControl
                  ariaLabel="Lọc kết quả đánh giá định cỡ"
                  value={calView}
                  onChange={setCalView}
                  options={[
                    { value: 'all', label: 'Tất cả', count: calSummary.total },
                    { value: 'change', label: 'Nên xem xét đổi', count: calSummary.changeCount },
                    { value: 'fit', label: 'Giữ nguyên', count: calSummary.fitCount },
                  ]}
                />
                {calTotal > calItems.length && (
                  <span className="t-small tabular-nums" style={{ color: 'var(--status-warning)' }}>
                    Hiển thị {calItems.length}/{calTotal} câu đầu tiên. Thu hẹp phạm vi đề cương để rà soát thêm.
                  </span>
                )}
              </div>

              {calFiltered.length === 0 ? (
                <EmptyState
                  title="Không có câu hỏi thuộc nhóm này"
                  text="Thử chuyển sang tab Tất cả để xem đầy đủ danh sách."
                />
              ) : (
                <div className="t-table-wrap" style={{ maxHeight: '55vh', overflowY: 'auto' }}>
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th style={{ minWidth: 260 }}>Câu hỏi</th>
                        <th style={{ width: 112 }}>Lượt làm</th>
                        <th style={{ width: 96 }}>Tỷ lệ đúng</th>
                        <th style={{ width: 116 }}>Mức ban đầu</th>
                        <th style={{ minWidth: 190 }}>Đánh giá đề xuất</th>
                        <th style={{ width: 88 }}>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {calFiltered.map(({ item, assessment }) => {
                        const plainPrompt = (item.prompt || '').replace(/\s+/g, ' ').trim();
                        const truncatedPrompt = plainPrompt.length > 110
                          ? `${plainPrompt.slice(0, 110)}…`
                          : plainPrompt;
                        return (
                          <tr key={item.id}>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                                {item.asset_code && (
                                  <span className="t-small" style={{ color: 'var(--brand-ink)', fontWeight: 600 }}>
                                    {item.asset_code}
                                  </span>
                                )}
                                <span
                                  style={{
                                    color: 'var(--text-primary)',
                                    overflowWrap: 'break-word',
                                    lineHeight: 1.4,
                                  }}
                                  title={plainPrompt}
                                >
                                  {truncatedPrompt || '(Câu hỏi không có nội dung chữ)'}
                                </span>
                                {item.lesson_title && (
                                  <span className="t-small" style={{ color: 'var(--text-muted)' }}>
                                    {item.lesson_title}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="tabular-nums">
                              <strong>{assessment.responseCount}</strong>
                              <div className="t-small" style={{ color: 'var(--text-muted)' }}>
                                {assessment.correctCount} đúng
                              </div>
                            </td>
                            <td className="tabular-nums">
                              <strong>{assessment.correctRatePct !== null ? `${assessment.correctRatePct}%` : '—'}</strong>
                              {assessment.observedLevelLabel && (
                                <div className="t-small" style={{ color: 'var(--text-muted)' }}>
                                  {assessment.observedLevelLabel}
                                </div>
                              )}
                            </td>
                            <td>
                              <span className="em-qbadge em-qbadge--diff" data-level={item.difficulty || 'MEDIUM'}>
                                {assessment.initialDifficultyLabel}
                              </span>
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                                <Tone tone={assessment.shouldChange ? 'warning' : 'success'}>
                                  {assessment.shouldChange ? 'Nên đổi mức' : 'Giữ nguyên'}
                                </Tone>
                                <span
                                  className="t-small"
                                  style={{ color: 'var(--text-secondary)', lineHeight: 1.35 }}
                                  title={assessment.fullAssessment}
                                >
                                  {assessment.changeVerdict} · {assessment.shortAssessment}
                                </span>
                              </div>
                            </td>
                            <td>
                              <Btn
                                small
                                variant="ghost"
                                onClick={() => {
                                  setCalModalOpen(false);
                                  onOpenDetailDrawer(item);
                                }}
                              >
                                Chi tiết
                              </Btn>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </Modal>
      )}

      {/* Modal Xuất / In rà soát câu hỏi */}
      <QuestionBankExportReviewModal
        open={exportOpen}
        bankScope={bankScope}
        courseId={activeCourseId || undefined}
        topicId={activeTopicId || undefined}
        chapterId={activeChapterId || undefined}
        lessonId={activeLessonId || undefined}
        questionTypeFilter={questionTypeFilter || undefined}
        difficultyFilter={difficultyFilter || undefined}
        workflowFilter={workflowFilter || undefined}
        searchQuery={search || undefined}
        selectedQuestions={selectedQuestionObjects}
        scopeTitle={scopeHeading}
        onClose={() => setExportOpen(false)}
      />

      {/* Modal Chuyển chương / mục đề cương */}
      {Boolean(moveTargets) && (
      <Modal
        width={560}
        onClose={() => setMoveTargets(null)}
        titleBadge={<Badge kind="bankScope" value={bankScope} />}
        title={`Chuyển chương / mục cho ${moveTargets?.length || 0} câu hỏi${moveCourseTree ? ` · ${moveCourseTree.code}` : ''}`}
        footer={
          <div className="t-actions" style={{ justifyContent: 'flex-end' }}>
            <Btn variant="ghost" onClick={() => setMoveTargets(null)}>Hủy</Btn>
            <Btn variant="primary" loading={moving} onClick={() => void submitMoveCurriculum({ preventDefault: () => {} } as React.FormEvent)}>
              Lưu vị trí mới
            </Btn>
          </div>
        }
      >
        <form onSubmit={submitMoveCurriculum} className="t-stack">
          <div className="t-form-grid">
            <Field label="Chủ đề (tùy chọn)">
              <UiSelect
                className="t-input"
                value={moveTopicId}
                onChange={(e) => {
                  setMoveTopicId(e.target.value);
                  setMoveChapterId('');
                  setMoveLessonId('');
                }}
              >
                <option value="">— Nội dung chung môn học —</option>
                {(moveCourseTree?.topics || []).map((t) => (
                  <option key={t.id} value={t.id}>{t.title}</option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Chương">
              <UiSelect
                className="t-input"
                value={moveChapterId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setMoveChapterId(cid);
                  setMoveLessonId('');
                  const matched = moveChapters.find((c) => c.id === cid);
                  if (matched && !moveTopicId) setMoveTopicId(matched.topicId);
                }}
              >
                <option value="">— Nội dung chung (chưa gắn chương) —</option>
                {moveChapters.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </UiSelect>
            </Field>
          </div>

          {moveLessons.length > 0 && (
            <Field label="Bài học cụ thể (nếu muốn gắn ở cấp lá)">
              <UiSelect
                className="t-input"
                value={moveLessonId}
                onChange={(e) => setMoveLessonId(e.target.value)}
              >
                <option value="">— Cấp Chương (không gắn bài học lá) —</option>
                {moveLessons.map((l) => (
                  <option key={l.id} value={l.id}>{l.title}</option>
                ))}
              </UiSelect>
            </Field>
          )}
        </form>
      </Modal>
      )}
      {/* Xác nhận xóa hàng loạt */}
      {confirmBulkDelete && (
        <ConfirmDialog
          title={`Xóa ${selectedIds.size} câu hỏi đã chọn?`}
          message="Các câu hỏi chưa bị khóa quy trình sẽ được gỡ khỏi ngân hàng. Bạn vẫn có thể khôi phục từ cơ sở dữ liệu nếu cần."
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setConfirmBulkDelete(false)}
          onConfirm={async () => {
            setConfirmBulkDelete(false);
            await runBulkAction('delete');
          }}
        />
      )}
    </div>
  );
};
