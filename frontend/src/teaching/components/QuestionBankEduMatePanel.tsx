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
} from '../api';
import { BankTreeSelectedNode } from './BankFolderTreeSidebar';
import { MathText } from './LatexSupport';
import { evaluateQuestionCalibration } from './questionCalibration';
import { QuestionBankExportReviewModal } from './QuestionBankExportReviewModal';
import { QuestionMediaPreview } from './QuestionMediaControl';
import {
  EMPTY_KNOWLEDGE_MAPPING,
  KnowledgeMappingFields,
  KnowledgeMappingValue,
} from './KnowledgeMappingFields';
import { Badge,
  Btn,
  EmptyState,
  ErrorState,
  Field,
  SearchInput,
  Loading,
  Modal,
  Pagination,
  Tone,
  errMsg,
  label,
  useToast, UiSelect } from '../ui';
import { IconPlus, IconPrinter, IconUpload } from './Icons';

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

function fmtShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('vi-VN');
}

interface QuestionBankEduMatePanelProps {
  bankScope: BankScope;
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
  liEnabled?: boolean;
  mappingFilter?: 'all' | 'mapped' | 'unmapped';
  onMappingFilterChange?: (v: 'all' | 'mapped' | 'unmapped') => void;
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
  liEnabled = false,
  mappingFilter = 'all',
  onMappingFilterChange,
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

  // Move curriculum modal state
  const [moveTargets, setMoveTargets] = useState<BankQuestionRow[] | null>(null);
  const [moveTopicId, setMoveTopicId] = useState('');
  const [moveChapterId, setMoveChapterId] = useState('');
  const [moveLessonId, setMoveLessonId] = useState('');
  const [moving, setMoving] = useState(false);

  // Bulk knowledge mapping & import/export modal state
  const [bulkMapOpen, setBulkMapOpen] = useState(false);
  const [bulkMapDraft, setBulkMapDraft] = useState<KnowledgeMappingValue>(EMPTY_KNOWLEDGE_MAPPING);
  const [bulkMappingBusy, setBulkMappingBusy] = useState(false);
  const [mapIoOpen, setMapIoOpen] = useState(false);
  const [mapImportJson, setMapImportJson] = useState('');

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
        ? 'Tất cả câu hỏi Kho Khảo thí'
        : 'Tất cả câu hỏi Kho Giảng dạy';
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

  const runBulkAction = async (action: 'delete' | 'set_difficulty' | 'submit_review', difficulty?: QuestionDifficulty) => {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      const res = await masterApi.bulkActionQuestions({
        ids: [...selectedIds],
        action,
        difficulty,
      });
      const skippedMsg =
        res.skipped.length > 0
          ? ` (${res.skipped.length} câu ở trạng thái Khóa/Chính thức được bỏ qua)`
          : '';
      toast({
        title: `Đã xử lý ${res.affected_count} câu hỏi${skippedMsg}`,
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

  return (
    <div className="em-qb-main-card">
      {/* 1. Header ngữ cảnh + dãy nút thao tác chuẩn EduMate */}
      <div className="em-qb-header">
        <div className="em-qb-header__title-wrap">
          <Btn small variant="secondary" className="em-mobile-tree-btn" onClick={onOpenMobileTree}>
            Đề cương ({selectedNode.level === 'ALL' ? 'Tất cả' : selectedNode.title})
          </Btn>
          <div style={{ minWidth: 0 }}>
            <h2 className="em-qb-heading">{scopeHeading}</h2>
            <p className="em-qb-subheading">
              {bankScope === 'EXAM_BANK'
                ? 'Kho Khảo thí bảo mật — Câu hỏi kiểm tra chính thức, phục vụ Ma trận & Đề\u00A0thi'
                : 'Kho Giảng dạy — Câu hỏi luyện tập & ôn tập gắn trực tiếp vào bài giảng'}
            </p>
          </div>
        </div>

        <div className="em-qb-toolbar-actions">
          {liEnabled && activeCourseId && (
            <Btn small variant="secondary" onClick={() => setMapIoOpen(true)}>
              Import/Export ánh xạ
            </Btn>
          )}
          <Btn small variant="secondary" onClick={() => setExportOpen(true)} icon={<IconPrinter size={14} />}>
            Xuất / In rà soát câu hỏi
          </Btn>
          <Btn small variant="secondary" disabled={!canCreate} onClick={onOpenImport} icon={<IconUpload size={14} />}>
            Import câu hỏi
          </Btn>
          <Btn small variant="primary" disabled={!canCreate} onClick={onOpenCreate} icon={<IconPlus size={14} />}>
            Tạo câu hỏi
          </Btn>
        </div>
      </div>

      {/* 2. Thanh thống kê gọn nhẹ theo tổng quan, 4 mức độ khó và trạng thái duyệt */}
      <div className="em-stats-strip" aria-label="Thống kê nhanh ngân hàng câu hỏi">
        <div className="em-stats-group em-stats-group--summary">
          <span className="em-stats-total tabular-nums">
            {loading && items.length === 0 ? 'Đang tải…' : `Tổng ${effectiveStats.total_count} câu`}
          </span>
          <span className={`em-stat-item${effectiveStats.mcq_count === 0 ? ' is-zero' : ''}`}>
            <span>Trắc nghiệm</span>
            <strong className="tabular-nums">{effectiveStats.mcq_count}</strong>
          </span>
          <span className={`em-stat-item${effectiveStats.essay_count === 0 ? ' is-zero' : ''}`}>
            <span>Tự luận</span>
            <strong className="tabular-nums">{effectiveStats.essay_count}</strong>
          </span>
        </div>

        <span className="em-stats-divider" aria-hidden="true" />

        <div className="em-stats-group">
          {[
            { key: 'easy', label: 'Dễ', count: effectiveStats.easy_count },
            { key: 'medium', label: 'TB', count: effectiveStats.medium_count },
            { key: 'hard', label: 'Khó', count: effectiveStats.hard_count },
            { key: 'vhard', label: 'Rất khó', count: effectiveStats.very_hard_count },
          ].map((d) => (
            <span key={d.key} className={`em-stat-item${d.count === 0 ? ' is-zero' : ''}`}>
              <span className="em-stat-dot" data-tone={d.key} aria-hidden="true" />
              <span>{d.label}</span>
              <strong className="tabular-nums">{d.count}</strong>
            </span>
          ))}
        </div>

        <span className="em-stats-divider" aria-hidden="true" />

        <div className="em-stats-group">
          {[
            { key: 'official', label: 'Chính thức', count: effectiveStats.official_count },
            { key: 'review', label: 'Chờ duyệt', count: effectiveStats.review_count + effectiveStats.approved_count },
            { key: 'draft', label: 'Nháp', count: effectiveStats.draft_count },
          ].map((s) => (
            <span key={s.key} className={`em-stat-item${s.count === 0 ? ' is-zero' : ''}`}>
              <span className="em-stat-dot" data-tone={s.key} aria-hidden="true" />
              <span>{s.label}</span>
              <strong className="tabular-nums">{s.count}</strong>
            </span>
          ))}
        </div>
      </div>

      {/* 3. Hàng lọc ngang (4 hoặc 5 cột khi Kho Khảo thí có lọc Định cỡ) */}
      <div className={showInlineCalibration ? 'em-qb-filters-5' : 'em-qb-filters-4'}>
        <SearchInput
          value={search}
          onChange={(v) => {
            onSearchChange(v);
            onPageChange(1);
          }}
          placeholder="Tìm câu hỏi…"
          label="Tìm nội dung câu hỏi"
        />

        <UiSelect
          className="t-input"
          aria-label="Lọc theo trạng thái duyệt"
          value={workflowFilter}
          onChange={(e) => {
            onWorkflowFilterChange(e.target.value as AssetWorkflowStatus | '');
            onPageChange(1);
          }}
        >
          {WORKFLOW_OPTIONS.map((o) => (
            <option key={o.value || 'ALL'} value={o.value}>{o.label}</option>
          ))}
        </UiSelect>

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
        {liEnabled && onMappingFilterChange && (
          <UiSelect
            className="t-input"
            aria-label="Lọc theo phân loại kiến thức"
            value={mappingFilter}
            onChange={(e) => {
              onMappingFilterChange(e.target.value as 'all' | 'mapped' | 'unmapped');
              onPageChange(1);
            }}
          >
            <option value="all">Ánh xạ kiến thức: Tất cả</option>
            <option value="mapped">Đã gắn kiến thức</option>
            <option value="unmapped">Chưa gắn kiến thức</option>
          </UiSelect>
        )}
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
              <span className="t-small tabular-nums">
                Đã chọn <strong>{selectedIds.size}</strong>
              </span>
              <Btn small variant="secondary" onClick={() => openMoveCurriculum(selectedQuestionObjects)}>
                Chuyển chương/mục
              </Btn>
              {liEnabled && (
                <Btn
                  small
                  variant="secondary"
                  onClick={() => {
                    setBulkMapDraft(EMPTY_KNOWLEDGE_MAPPING);
                    setBulkMapOpen(true);
                  }}
                >
                  Gắn kiến thức hàng loạt
                </Btn>
              )}
              <Btn small variant="secondary" loading={bulkBusy} onClick={() => runBulkAction('submit_review')}>
                Gửi duyệt
              </Btn>
              <UiSelect
                className="t-input"
                style={{ minHeight: 34, padding: '4px 10px', width: 'auto' }}
                defaultValue=""
                aria-label="Đổi độ khó hàng loạt"
                onChange={(e) => {
                  if (!e.target.value) return;
                  runBulkAction('set_difficulty', e.target.value as QuestionDifficulty);
                  e.target.value = '';
                }}
              >
                <option value="">Đổi độ khó…</option>
                <option value="EASY">Dễ</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HARD">Khó</option>
                <option value="VERY_HARD">Rất khó</option>
              </UiSelect>
              <Btn small variant="danger" loading={bulkBusy} onClick={() => runBulkAction('delete')}>
                Xóa đã chọn
              </Btn>
              <Btn small variant="ghost" onClick={() => setSelectedIds(new Set())}>
                Bỏ chọn
              </Btn>
            </div>
          )}
        </div>
      )}

      {/* 5. Danh sách thẻ câu hỏi EduMate Card Stream */}
      {loading && items.length === 0 && <Loading rows={4} />}
      {Boolean(error) && <ErrorState error={error} onRetry={onRetry} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState
          title="Chưa có câu hỏi nào trong phạm vi này"
          text={
            bankScope === 'EXAM_BANK'
              ? 'Nhấn "+ Tạo câu hỏi" hoặc "Import câu hỏi" để bổ sung câu hỏi cho Kho Khảo thí.'
              : 'Chọn bài học ở cây Đề cương hoặc nhấn "+ Tạo câu hỏi" / "Import câu hỏi" để thêm mới.'
          }
          action={
            <div className="t-actions" style={{ justifyContent: 'center' }}>
              <Btn small variant="primary" disabled={!canCreate} onClick={onOpenCreate} icon={<IconPlus size={14} />}>
                Tạo câu hỏi ngay
              </Btn>
              <Btn small variant="secondary" disabled={!canCreate} onClick={onOpenImport}>
                Import câu hỏi
              </Btn>
            </div>
          }
        />
      )}

      {!error && items.length > 0 && (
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
              <article key={item.id} className={`em-qcard ${checked ? 'is-selected' : ''}`}>
                <div className="em-qcard-top">
                  <div className="em-qcard-badges">
                    <input
                      type="checkbox"
                      className="em-qcard-checkbox"
                      checked={checked}
                      onChange={() => toggleSelectOne(item.id)}
                      aria-label={item.asset_code ? `Chọn câu hỏi ${item.asset_code}` : 'Chọn câu hỏi'}
                    />
                    <Badge kind="assetWorkflow" value={item.workflow_status || 'DRAFT'} />
                    <span className="em-qbadge">
                      {label('questionType', item.question_type)}
                    </span>
                    {item.knowledge_mapping && (
                      <Tone tone={item.knowledge_mapping.mapped ? 'info' : 'warning'}>
                        {item.knowledge_mapping.mapped
                          ? item.knowledge_mapping.primary_kc_name || `Đã gắn ${item.knowledge_mapping.child_mapped_count} câu con`
                          : 'Chưa gắn kiến thức'}
                      </Tone>
                    )}
                    <span className="em-qmeta-group">
                      <span className="em-diff-dot" data-level={item.difficulty || 'MEDIUM'}>
                        {label('difficulty', item.difficulty || 'MEDIUM')}
                      </span>
                      <span className="em-qmeta-sep" aria-hidden="true">·</span>
                      <strong className="em-qmeta-score tabular-nums">{item.points}đ</strong>
                      <span className="em-qmeta-sep" aria-hidden="true">·</span>
                      <span className="em-qmeta-date tabular-nums">
                        {fmtShortDate(item.updated_at || item.created_at)}
                      </span>
                    </span>
                    {calEval.responseCount > 0 && calEval.correctRatePct !== null && (
                      <span
                        className="em-qbadge em-qbadge--cal tabular-nums"
                        data-tone={calEval.tone}
                        title={calEval.fullAssessment}
                      >
                        {calEval.responseCount} lượt làm · Đúng {calEval.correctRatePct}% · {calEval.shortAssessment}
                      </span>
                    )}
                  </div>

                  <div className="em-qcard-actions">
                    {item.asset_id && (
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
                  onClick={() => onOpenDetailDrawer(item)}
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
                  {item.media_url && <QuestionMediaPreview url={item.media_url} mediaType={item.media_type} compact />}
                </div>
              </article>
            );
          })}

          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            itemLabel="câu hỏi"
            alwaysShow
            onChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
          />
        </div>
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

      {/* Modal Gắn kiến thức hàng loạt */}
      {bulkMapOpen && (
        <Modal
          width={600}
          onClose={() => setBulkMapOpen(false)}
          title={`Gắn kiến thức cho ${selectedIds.size} câu hỏi`}
          footer={
            <div className="t-actions" style={{ justifyContent: 'flex-end' }}>
              <Btn variant="ghost" onClick={() => setBulkMapOpen(false)}>Hủy</Btn>
              <Btn
                variant="primary"
                loading={bulkMappingBusy}
                onClick={async () => {
                  const targetCourseId = activeCourseId || selectedQuestionObjects[0]?.course_id || '';
                  if (!targetCourseId || !bulkMapDraft.primary_kc_id) {
                    toast({ tone: 'error', title: 'Chưa chọn kiến thức chính', detail: 'Vui lòng chọn ít nhất kiến thức chính để gán hàng loạt.' });
                    return;
                  }
                  setBulkMappingBusy(true);
                  try {
                    const r = await masterApi.bulkSaveQuestionKnowledgeMapping({
                      course_id: targetCourseId,
                      question_ids: Array.from(selectedIds),
                      primary_kc_id: bulkMapDraft.primary_kc_id,
                      related_kc_ids: bulkMapDraft.related_kc_ids,
                      dimensions: bulkMapDraft.dimensions,
                    });
                    toast({ tone: 'success', title: `Đã gắn kiến thức cho ${r.updated_count} câu hỏi` });
                    setBulkMapOpen(false);
                    setSelectedIds(new Set());
                    onReloadAll();
                  } catch (ex) {
                    toast({ tone: 'error', title: 'Không thể gắn kiến thức hàng loạt', detail: errMsg(ex) });
                  } finally {
                    setBulkMappingBusy(false);
                  }
                }}
              >
                Áp dụng hàng loạt
              </Btn>
            </div>
          }
        >
          <KnowledgeMappingFields
            courseId={activeCourseId || selectedQuestionObjects[0]?.course_id || ''}
            lessonId={activeLessonId || undefined}
            value={bulkMapDraft}
            onChange={setBulkMapDraft}
          />
        </Modal>
      )}

      {/* Modal Export/Import Ánh xạ kiến thức */}
      {mapIoOpen && activeCourseId && (
        <Modal
          width={580}
          onClose={() => setMapIoOpen(false)}
          title="Xuất / Nhập dữ liệu ánh xạ kiến thức"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="t-small t-muted">Xuất danh sách ánh xạ hiện có của môn học để kiểm tra hoặc sao chép sang môi trường khác.</span>
              <Btn
                small
                variant="secondary"
                onClick={async () => {
                  try {
                    const exported = await masterApi.exportCourseKnowledgeMappings(activeCourseId);
                    const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `knowledge_mappings_${activeCourseId}.json`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  } catch (ex) {
                    toast({ tone: 'error', title: 'Không thể xuất dữ liệu', detail: errMsg(ex) });
                  }
                }}
              >
                Tải file JSON ánh xạ
              </Btn>
            </div>
            <Field label="Nhập nhanh từ JSON (dán mảng items hoặc toàn bộ file JSON đã xuất)">
              <textarea
                className="t-input"
                rows={6}
                value={mapImportJson}
                onChange={(e) => setMapImportJson(e.target.value)}
                placeholder='[{"target_id":"qb_...","primary_kc_stable_key":"...","dimensions":{}}]'
              />
            </Field>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Btn variant="ghost" onClick={() => setMapIoOpen(false)}>Đóng</Btn>
              <Btn
                variant="primary"
                loading={bulkMappingBusy}
                onClick={async () => {
                  try {
                    const parsed = JSON.parse(mapImportJson);
                    const itemsArr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
                    setBulkMappingBusy(true);
                    const r = await masterApi.importCourseKnowledgeMappings(activeCourseId, { items: itemsArr });
                    toast({ tone: 'success', title: `Đã nhập ${r.imported_count} ánh xạ`, detail: r.skipped_count > 0 ? `Bỏ qua ${r.skipped_count} mục.` : undefined });
                    setMapIoOpen(false);
                    setMapImportJson('');
                    onReloadAll();
                  } catch (ex) {
                    toast({ tone: 'error', title: 'Dữ liệu JSON không hợp lệ hoặc import thất bại', detail: errMsg(ex) });
                  } finally {
                    setBulkMappingBusy(false);
                  }
                }}
              >
                Nhập ánh xạ
              </Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
