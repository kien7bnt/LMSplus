/**
 * Tab Ngân hàng bài tập/kiểm tra (chỉ thuộc Kho giảng dạy — TEACHING_BANK):
 * - Gộp chung Bài tập & Bài kiểm tra trong một danh sách duy nhất.
 * - Lọc nhanh loại bài bằng dropdown select ("Tất cả loại bài" | "Bài tập" | "Bài kiểm tra").
 * - Cột bảng: Tên bài, Loại bài, Thời lượng (phút), Bắt buộc, Số câu, Tổng điểm, Trạng thái, Thao tác.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AssignmentBankItem,
  AssignmentSubmissionType,
  AssetWorkflowStatus,
  BankQuestionRow,
  BankTreeCourse,
  CourseExamTemplateDetail,
  CourseExamTemplateItem,
  ExamScopeType,
  QuestionDifficulty,
  QuestionSpec,
  ScoringPolicy,
  masterApi,
} from '../../../api';
import { BankTreeSelectedNode } from '../../../components/BankFolderTreeSidebar';
import {
  BankQuestionAttachment,
  BankQuestionPicker,
  extractBankQuestionAttachments,
} from '../../../components/BankQuestionPicker';
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconEdit,
  IconEye,
  IconHistory,
  IconPlus,
  IconTrash,
  IconX,
} from '../../../components/Icons';
import { LatexInputControl, MathText } from '../../../components/LatexSupport';
import { MatchingConnectBoard } from '../../../components/MatchingConnectBoard';
import { OutcomeMultiSelectField } from '../../../components/OutcomeHelpers';
import { QuestionMediaPreview } from '../../../components/QuestionMediaControl';
import { StudentQuestionMediaList } from '../../../components/StudentQuestionInputs';
import {
  Badge,
  Btn,
  ConfirmDialog,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  Field,
  FilterChipBar,
  Loading,
  MandatoryMark,
  Modal,
  Pagination,
  ProgressMeter,
  SearchInput,
  SearchableSelect,
  SegmentedControl,
  Tone,
  UiSelect,
  WizardSheetModal,
  errMsg,
  fmtDateTime,
  fmtScore,
  fromDateTimeLocal,
  label,
  lockBodyScroll,
  normalizeViText,
  safeHref,
  toDateTimeLocal,
  unlockBodyScroll,
  useAsync,
  useDebounced,
  useToast,
  NumberInput,
} from '../../../ui';
import { CurriculumLocationCard, LeafLessonOption } from './shared';

export type AssessmentsSubView = 'all' | 'assignments' | 'exam_templates';

type UnifiedAssessmentRow =
  | {
      kind: 'ASSIGNMENT';
      id: string;
      title: string;
      durationMinutes: number | null;
      isMandatory: boolean;
      questionCount: number;
      totalPoints: number | null;
      workflowStatus: AssetWorkflowStatus;
      updatedAt: string;
      assetId: string | null;
      canEdit: boolean;
      canApprove: boolean;
      assignment: AssignmentBankItem;
    }
  | {
      kind: 'EXAM_TEMPLATE';
      id: string;
      title: string;
      durationMinutes: number | null;
      isMandatory: boolean;
      questionCount: number;
      totalPoints: number | null;
      workflowStatus: AssetWorkflowStatus;
      updatedAt: string;
      assetId: string | null;
      canEdit: boolean;
      canApprove: boolean;
      examTemplate: CourseExamTemplateItem;
    };

export interface AssignmentsExamsTabProps {
  embeddedCourseId?: string;
  isPersonalOnly?: boolean;
  selectedNode: BankTreeSelectedNode;
  treeCourses: BankTreeCourse[];
  editableCourseIds: Set<string>;
  lessonOptions: LeafLessonOption[];
  scopedLessonOptions: LeafLessonOption[];
  defaultLessonId: string;
  canCreateAny: boolean;
  treeLoading: boolean;
  reloadNonce: number;
  initialView?: AssessmentsSubView;
  onViewChange?: (view: AssessmentsSubView) => void;
  onReload: () => void;
  onOpenMobileTree: () => void;
  onOpenWorkflow: (assetId: string, onReturn?: () => void) => void;
}

export const AssignmentsExamsTab: React.FC<AssignmentsExamsTabProps> = ({
  embeddedCourseId,
  isPersonalOnly = false,
  selectedNode,
  treeCourses,
  editableCourseIds,
  lessonOptions,
  scopedLessonOptions,
  defaultLessonId,
  canCreateAny,
  treeLoading,
  reloadNonce,
  initialView = 'all',
  onViewChange,
  onReload,
  onOpenMobileTree,
  onOpenWorkflow,
}) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });

  const [typeFilter, setTypeFilter] = useState<AssessmentsSubView>(initialView);
  useEffect(() => {
    setTypeFilter(initialView);
  }, [initialView]);

  const handleTypeFilterChange = (next: AssessmentsSubView) => {
    setTypeFilter(next);
    if (next !== 'exam_templates') setScopeFilter('');
    setPage(1);
    onViewChange?.(next);
  };

  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [workflowFilter, setWorkflowFilter] = useState<AssetWorkflowStatus | ''>('');
  const [scopeFilter, setScopeFilter] = useState<'' | ExamScopeType>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [localReloadNonce, setLocalReloadNonce] = useState(0);

  const [detailAssignment, setDetailAssignment] = useState<AssignmentBankItem | null>(null);
  const [createAssignmentOpen, setCreateAssignmentOpen] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<AssignmentBankItem | null>(null);

  const [detailExam, setDetailExam] = useState<CourseExamTemplateItem | null>(null);
  const [createExamOpen, setCreateExamOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<CourseExamTemplateItem | null>(null);

  const [approveExamTarget, setApproveExamTarget] = useState<{
    item: CourseExamTemplateItem;
    action: 'SUBMIT_REVIEW' | 'APPROVE' | 'RETURN_DRAFT';
  } | null>(null);
  const [approvingExam, setApprovingExam] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const selectedCourseCanEdit = useMemo(() => {
    if (selectedNode.level === 'ALL') return treeCourses.some((c) => c.can_edit);
    const found = treeCourses.find((c) => c.id === selectedNode.courseId);
    return Boolean(found?.can_edit);
  }, [treeCourses, selectedNode]);

  const scopedCourseId =
    selectedNode.level !== 'ALL' ? selectedNode.courseId : embeddedCourseId || undefined;
  const scopedTopicId = selectedNode.level === 'TOPIC' ? selectedNode.topicId : undefined;
  const scopedChapterId = selectedNode.level === 'CHAPTER' ? selectedNode.chapterId : undefined;
  const scopedLessonId = selectedNode.level === 'LESSON' ? selectedNode.lessonId : undefined;

  const assignmentsRes = useAsync(
    () =>
      typeFilter !== 'exam_templates'
        ? masterApi.listAssignmentBank({
            bank_scope: 'TEACHING_BANK',
            course_id: scopedCourseId,
            topic_id: scopedTopicId,
            chapter_id: scopedChapterId,
            lesson_id: scopedLessonId,
            workflow_status: workflowFilter || undefined,
            q: dq.trim() || undefined,
            page: 1,
            page_size: 200,
          })
        : Promise.resolve(null),
    [
      typeFilter,
      scopedCourseId,
      scopedTopicId,
      scopedChapterId,
      scopedLessonId,
      workflowFilter,
      dq,
      reloadNonce,
      localReloadNonce,
    ]
  );

  const examsRes = useAsync(
    () =>
      typeFilter !== 'assignments'
        ? masterApi.listBankExamTemplates({
            bank_scope: 'TEACHING_BANK',
            course_id: scopedCourseId,
            topic_id: scopedTopicId,
            chapter_id: scopedChapterId,
            lesson_id: scopedLessonId,
            scope_type: scopeFilter || undefined,
            workflow_status: workflowFilter || undefined,
            q: dq.trim() || undefined,
            page: 1,
            page_size: 200,
          })
        : Promise.resolve(null),
    [
      typeFilter,
      scopedCourseId,
      scopedTopicId,
      scopedChapterId,
      scopedLessonId,
      scopeFilter,
      workflowFilter,
      dq,
      reloadNonce,
      localReloadNonce,
    ]
  );

  const mergedRows = useMemo<UnifiedAssessmentRow[]>(() => {
    const out: UnifiedAssessmentRow[] = [];
    if (typeFilter !== 'exam_templates' && assignmentsRes.data?.items) {
      for (const a of assignmentsRes.data.items) {
        out.push({
          kind: 'ASSIGNMENT',
          id: `assignment:${a.id}`,
          title: a.title,
          durationMinutes: null,
          isMandatory: a.is_mandatory !== false,
          questionCount: getAssignmentQuestionCount(a),
          totalPoints: Number.isFinite(Number(a.max_score)) ? Number(a.max_score) : null,
          workflowStatus: (a.workflow_status || 'OFFICIAL') as AssetWorkflowStatus,
          updatedAt: a.updated_at || '',
          assetId: a.asset_id || null,
          canEdit: editableCourseIds.has(a.course_id),
          canApprove: false,
          assignment: a,
        });
      }
    }
    if (typeFilter !== 'assignments' && examsRes.data?.items) {
      for (const tpl of examsRes.data.items) {
        const resolvedPoints =
          tpl.total_points !== undefined && tpl.total_points !== null
            ? Number(tpl.total_points)
            : tpl.paper_set_total_points !== undefined && tpl.paper_set_total_points !== null
              ? Number(tpl.paper_set_total_points)
              : tpl.blueprint_total_points !== undefined && tpl.blueprint_total_points !== null
                ? Number(tpl.blueprint_total_points)
                : null;
        out.push({
          kind: 'EXAM_TEMPLATE',
          id: `exam:${tpl.id}`,
          title: tpl.title,
          durationMinutes: Number(tpl.time_limit_minutes || 0) || null,
          isMandatory: Boolean(tpl.is_mandatory),
          questionCount: getExamTemplateQuestionsCount(tpl),
          totalPoints: resolvedPoints,
          workflowStatus: (tpl.workflow_status || 'DRAFT') as AssetWorkflowStatus,
          updatedAt: tpl.updated_at || '',
          assetId: tpl.asset_id || null,
          canEdit: Boolean(tpl.can_edit),
          canApprove: Boolean(tpl.can_approve),
          examTemplate: tpl,
        });
      }
    }
    out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return out;
  }, [typeFilter, assignmentsRes.data, examsRes.data, editableCourseIds]);

  const totalCount =
    typeFilter === 'assignments'
      ? (assignmentsRes.data?.total ?? mergedRows.length)
      : typeFilter === 'exam_templates'
        ? (examsRes.data?.total ?? mergedRows.length)
        : (assignmentsRes.data?.total ?? 0) + (examsRes.data?.total ?? 0);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return mergedRows.slice(start, start + pageSize);
  }, [mergedRows, page, pageSize]);

  useEffect(() => {
    setPage(1);
  }, [selectedNode, typeFilter, scopeFilter, workflowFilter, dq]);

  const isLoading =
    (typeFilter !== 'exam_templates' && assignmentsRes.loading) ||
    (typeFilter !== 'assignments' && examsRes.loading);
  const hasNoData =
    (typeFilter !== 'exam_templates' && !assignmentsRes.data) ||
    (typeFilter !== 'assignments' && !examsRes.data);
  const firstError =
    (typeFilter !== 'exam_templates' ? assignmentsRes.error : null) ||
    (typeFilter !== 'assignments' ? examsRes.error : null);

  const reloadBoth = () => {
    setLocalReloadNonce((n) => n + 1);
    onReload();
  };

  const confirmExamWorkflowAction = async () => {
    if (!approveExamTarget) return;
    setApprovingExam(true);
    try {
      const updated = await masterApi.approveCourseExamTemplate(
        approveExamTarget.item.course_id,
        approveExamTarget.item.id,
        approveExamTarget.action
      );
      const labelMsg =
        approveExamTarget.action === 'APPROVE'
          ? 'Đã phê duyệt bài kiểm tra'
          : approveExamTarget.action === 'SUBMIT_REVIEW'
            ? 'Đã đánh dấu chính thức bài kiểm tra'
            : 'Đã trả bài kiểm tra về bản nháp';
      toast({ tone: 'success', title: labelMsg, detail: updated.title });
      setApproveExamTarget(null);
      setDetailExam(null);
      reloadBoth();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thực hiện được phê duyệt', detail: errMsg(ex) });
    } finally {
      setApprovingExam(false);
    }
  };

  const heading =
    selectedNode.level === 'ALL'
      ? 'Ngân hàng bài tập / kiểm tra'
      : selectedNode.level === 'COURSE'
        ? `Bài tập & kiểm tra môn ${selectedNode.title}`
        : selectedNode.title;

  const filterChips = [
    ...(typeFilter !== 'all'
      ? [
          {
            key: 'type',
            label: 'Loại bài',
            valueLabel: typeFilter === 'assignments' ? 'Bài tập' : 'Bài kiểm tra',
            onRemove: () => handleTypeFilterChange('all'),
          },
        ]
      : []),
    ...(scopeFilter
      ? [
          {
            key: 'scope',
            label: 'Phạm vi',
            valueLabel: EXAM_SCOPE_LABELS[scopeFilter] || scopeFilter,
            onRemove: () => setScopeFilter(''),
          },
        ]
      : []),
    ...(workflowFilter
      ? [
          {
            key: 'status',
            label: 'Trạng thái',
            valueLabel: label('assetWorkflow', workflowFilter),
            onRemove: () => setWorkflowFilter(''),
          },
        ]
      : []),
  ];

  const openRowDetail = (row: UnifiedAssessmentRow) => {
    if (row.kind === 'ASSIGNMENT') setDetailAssignment(row.assignment);
    else setDetailExam(row.examTemplate);
  };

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
              {isLoading && hasNoData
                ? 'Đang tải…'
                : `Tổng ${totalCount} ${typeFilter === 'assignments' ? 'bài tập' : typeFilter === 'exam_templates' ? 'bài kiểm tra' : 'bài'}`}
            </p>
          </div>
        </div>

        <div className="em-qb-toolbar-actions">
          <Btn
            small
            variant={typeFilter === 'exam_templates' ? 'primary' : 'secondary'}
            disabled={!selectedCourseCanEdit || !canCreateAny}
            onClick={() => setCreateExamOpen(true)}
            icon={<IconPlus size={14} />}
          >
            Thêm bài kiểm tra
          </Btn>
          <Btn
            small
            variant={typeFilter === 'exam_templates' ? 'secondary' : 'primary'}
            disabled={!canCreateAny}
            onClick={() => setCreateAssignmentOpen(true)}
            icon={<IconPlus size={14} />}
          >
            Thêm bài tập
          </Btn>
        </div>
      </div>

      {!treeLoading && !canCreateAny && (
        <div className="m-semantic-notice" data-tone="warning">
          Chưa có bài học nào trong các môn học bạn phụ trách. Hãy tạo ít nhất 1 Chương và 1 Bài học trong{' '}
          <strong>Môn học &amp; Giáo trình</strong> để gắn học liệu.
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <SegmentedControl<AssessmentsSubView>
            ariaLabel="Lọc theo loại bài"
            size="sm"
            value={typeFilter}
            onChange={handleTypeFilterChange}
            options={[
              {
                value: 'all',
                label: 'Tất cả',
                count:
                  assignmentsRes.data && examsRes.data
                    ? (assignmentsRes.data.total ?? 0) + (examsRes.data.total ?? 0)
                    : undefined,
              },
              {
                value: 'assignments',
                label: 'Bài tập',
                count: assignmentsRes.data ? (assignmentsRes.data.total ?? 0) : undefined,
              },
              {
                value: 'exam_templates',
                label: 'Bài kiểm tra',
                count: examsRes.data ? (examsRes.data.total ?? 0) : undefined,
              },
            ]}
          />

          <FilterChipBar
            inline
            chips={filterChips}
            onResetAll={() => {
              setQ('');
              handleTypeFilterChange('all');
              setScopeFilter('');
              setWorkflowFilter('');
            }}
          />
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: '1 1 240px', minWidth: 200 }}>
            <SearchInput
              value={q}
              onChange={(v) => {
                setQ(v);
                setPage(1);
              }}
              placeholder="Tìm tên bài tập, bài kiểm tra…"
              label="Tìm kiếm bài tập và bài kiểm tra"
            />
          </div>
          {typeFilter === 'exam_templates' && (
            <UiSelect
              className="t-input"
              style={{ width: 170 }}
              aria-label="Lọc theo phạm vi gắn kết"
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value as '' | ExamScopeType)}
            >
              <option value="">Tất cả phạm vi</option>
              <option value="COURSE">Toàn môn học</option>
              <option value="TOPIC">Theo Chủ đề</option>
              <option value="CHAPTER">Theo Chương</option>
              <option value="LESSON">Theo Bài học</option>
            </UiSelect>
          )}
          <div style={{ width: 185 }}>
            <SearchableSelect
              searchable={false}
              ariaLabel="Lọc theo trạng thái quy trình"
              value={workflowFilter}
              onChange={(v) => {
                setWorkflowFilter(v as AssetWorkflowStatus | '');
                setPage(1);
              }}
              options={
                isPersonalOnly
                  ? [
                      { value: '', label: 'Tất cả trạng thái' },
                      { value: 'OFFICIAL', label: 'Sẵn sàng' },
                      { value: 'DRAFT', label: 'Bản nháp' },
                    ]
                  : [
                      { value: '', label: 'Tất cả trạng thái' },
                      { value: 'OFFICIAL', label: 'Chính thức' },
                      { value: 'APPROVED', label: 'Đã duyệt' },
                      { value: 'REVIEW', label: 'Chờ thẩm định' },
                      { value: 'DRAFT', label: 'Bản nháp' },
                      { value: 'REJECTED', label: 'Trả sửa' },
                    ]
              }
            />
          </div>
        </div>
      </div>

      {isLoading && hasNoData && <Loading rows={4} />}
      {Boolean(firstError) && (
        <ErrorState
          error={firstError}
          onRetry={() => {
            if (typeFilter !== 'exam_templates') assignmentsRes.reload();
            if (typeFilter !== 'assignments') examsRes.reload();
          }}
        />
      )}
      {!isLoading && !firstError && mergedRows.length === 0 && (
        <EmptyState
          title={
            q.trim() || filterChips.length > 0
              ? 'Không tìm thấy bài tập hoặc bài kiểm tra phù hợp'
              : 'Chưa có bài tập hoặc bài kiểm tra nào ở nút này'
          }
          text={
            q.trim() || filterChips.length > 0
              ? 'Thử xóa từ khóa tìm kiếm hoặc đặt lại bộ lọc để xem toàn bộ danh sách.'
              : 'Nhấn "+ Thêm bài tập" hoặc "+ Thêm bài kiểm tra" để bổ sung vào Kho giảng dạy.'
          }
          action={
            q.trim() || filterChips.length > 0 ? (
              <Btn
                small
                variant="secondary"
                onClick={() => {
                  setQ('');
                  handleTypeFilterChange('all');
                  setScopeFilter('');
                  setWorkflowFilter('');
                  setPage(1);
                }}
              >
                Đặt lại bộ lọc
              </Btn>
            ) : undefined
          }
        />
      )}

      {!firstError && mergedRows.length > 0 && (
        <div className={isLoading ? 'em-refreshing' : undefined}>
          <div className="t-table-card t-table-wrap">
            <table className="t-table" style={{ tableLayout: 'fixed', width: '100%' }}>
              <colgroup>
                <col />
                {typeFilter !== 'assignments' && <col style={{ width: 92 }} />}
                <col style={{ width: 82 }} />
                <col style={{ width: 72 }} />
                <col style={{ width: 92 }} />
                <col style={{ width: 132 }} />
                <col style={{ width: isPersonalOnly ? 120 : 148 }} />
              </colgroup>
              <thead>
                <tr>
                  <th style={{ paddingLeft: 14, paddingRight: 12 }}>Tên bài</th>
                  {typeFilter !== 'assignments' && (
                    <th className="t-num-col t-nowrap" style={{ textAlign: 'center', paddingLeft: 8, paddingRight: 8 }}>
                      Thời lượng
                    </th>
                  )}
                  <th className="center t-nowrap" style={{ textAlign: 'center', paddingLeft: 8, paddingRight: 8 }}>
                    Bắt buộc
                  </th>
                  <th className="t-num-col t-nowrap" style={{ textAlign: 'right', paddingLeft: 8, paddingRight: 12 }}>
                    Số câu
                  </th>
                  <th className="t-num-col t-nowrap" style={{ textAlign: 'right', paddingLeft: 8, paddingRight: 12 }}>
                    Tổng điểm
                  </th>
                  <th className="t-nowrap" style={{ textAlign: 'center', paddingLeft: 8, paddingRight: 8 }}>
                    Trạng thái
                  </th>
                  <th className="t-actions-col t-nowrap" style={{ textAlign: 'center', paddingLeft: 8, paddingRight: 8 }}>
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((row) => {
                  const typeLabel = row.kind === 'ASSIGNMENT' ? 'Bài tập' : 'Bài kiểm tra';
                  const subContext =
                    selectedNode.level === 'LESSON'
                      ? typeLabel
                      : row.kind === 'ASSIGNMENT'
                        ? [typeLabel, row.assignment.course_code, row.assignment.lesson_title || row.assignment.chapter_title]
                            .filter(Boolean)
                            .join(' · ')
                        : [typeLabel, row.examTemplate.course_code, row.examTemplate.lesson_title || row.examTemplate.chapter_title]
                            .filter(Boolean)
                            .join(' · ');
                  return (
                  <tr
                    key={row.id}
                    className="em-clickable-row"
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('button, a, input')) return;
                      openRowDetail(row);
                    }}
                  >
                    <td style={{ fontSize: 13, paddingLeft: 14, paddingRight: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <ContentTypeSymbol
                          kind={row.kind === 'ASSIGNMENT' ? 'assignment' : 'quiz'}
                          size="sm"
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <button
                            type="button"
                            onClick={() => openRowDetail(row)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              margin: 0,
                              font: 'inherit',
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                              textAlign: 'left',
                              cursor: 'pointer',
                              lineHeight: 1.35,
                              width: '100%',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {row.kind === 'EXAM_TEMPLATE' ? <MathText text={row.title} /> : row.title}
                          </button>
                          <div
                            className="t-small t-muted"
                            style={{
                              fontSize: 12,
                              lineHeight: 1.3,
                              marginTop: 2,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={subContext}
                          >
                            {subContext}
                          </div>
                        </div>
                      </div>
                    </td>
                    {typeFilter !== 'assignments' && (
                      <td
                        className="t-num-col tabular-nums"
                        style={{ fontSize: 13, whiteSpace: 'nowrap', textAlign: 'center', paddingLeft: 8, paddingRight: 8 }}
                      >
                        {row.durationMinutes !== null ? `${row.durationMinutes} phút` : '—'}
                      </td>
                    )}
                    <td className="center" style={{ fontSize: 13, textAlign: 'center', paddingLeft: 8, paddingRight: 8 }}>
                      <MandatoryMark value={row.isMandatory} />
                    </td>
                    <td
                      className="t-num-col tabular-nums"
                      style={{ fontSize: 13, textAlign: 'right', paddingLeft: 8, paddingRight: 12 }}
                    >
                      {row.questionCount}
                    </td>
                    <td
                      className="t-num-col tabular-nums"
                      style={{ fontSize: 13, textAlign: 'right', paddingLeft: 8, paddingRight: 12 }}
                    >
                      {row.totalPoints !== null ? fmtScore(row.totalPoints) : '—'}
                    </td>
                    <td style={{ textAlign: 'center', paddingLeft: 8, paddingRight: 8, whiteSpace: 'nowrap' }}>
                      {isPersonalOnly ? (
                        <Tone tone={row.workflowStatus === 'DRAFT' ? 'neutral' : 'success'}>
                          {row.workflowStatus === 'DRAFT' ? 'Bản nháp' : 'Sẵn sàng'}
                        </Tone>
                      ) : (
                        <Badge kind="assetWorkflow" value={row.workflowStatus} />
                      )}
                    </td>
                    <td
                      className="t-actions-col"
                      style={{ textAlign: 'center', paddingLeft: 8, paddingRight: 8 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="t-course-row-actions" style={{ justifyContent: 'center' }}>
                        <button
                          type="button"
                          className="t-icon-action"
                          onClick={() => openRowDetail(row)}
                          aria-label={`Xem chi tiết ${row.kind === 'ASSIGNMENT' ? 'bài tập' : 'bài kiểm tra'} ${row.title}`}
                          title="Xem chi tiết"
                        >
                          <IconEye size={15} />
                        </button>
                        {!isPersonalOnly && row.assetId ? (
                          <button
                            type="button"
                            className="t-icon-action"
                            onClick={() => onOpenWorkflow(row.assetId!)}
                            aria-label={`Trạng thái & phiên bản: ${row.title}`}
                            title="Trạng thái & phiên bản"
                          >
                            <IconHistory size={15} />
                          </button>
                        ) : !isPersonalOnly && row.kind === 'EXAM_TEMPLATE' && row.workflowStatus !== 'OFFICIAL' && row.canEdit ? (
                          <button
                            type="button"
                            className="t-icon-action t-icon-action--success"
                            onClick={() => setApproveExamTarget({ item: row.examTemplate, action: 'APPROVE' })}
                            aria-label={`Đánh dấu chính thức bài kiểm tra ${row.title}`}
                            title="Đánh dấu chính thức"
                          >
                            <IconCheck size={15} />
                          </button>
                        ) : null}
                        {row.canEdit && (
                          <>
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => {
                                if (row.kind === 'ASSIGNMENT') setEditingAssignment(row.assignment);
                                else setEditingExam(row.examTemplate);
                              }}
                              aria-label={`Chỉnh sửa ${row.title}`}
                              title="Chỉnh sửa"
                            >
                              <IconEdit size={15} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              onClick={() => {
                                if (row.kind === 'ASSIGNMENT') {
                                  setConfirmDelete({
                                    title: `Xóa bài tập mẫu "${row.title}"?`,
                                    message: 'Bài tập mẫu sẽ bị xóa khỏi Kho giảng dạy.',
                                    onConfirm: async () => {
                                      try {
                                        await masterApi.deleteAssignmentBankItem(row.assignment.id);
                                        setConfirmDelete(null);
                                        push('Đã xóa bài tập mẫu', '', 'info');
                                        reloadBoth();
                                      } catch (ex) {
                                        push('Không xóa được bài tập mẫu', errMsg(ex), 'error');
                                      }
                                    },
                                  });
                                } else {
                                  setConfirmDelete({
                                    title: `Xóa bài kiểm tra "${row.title}"?`,
                                    message: 'Bài kiểm tra mẫu sẽ bị lưu trữ và không còn tự kế thừa vào các Lớp môn học mới.',
                                    onConfirm: async () => {
                                      try {
                                        await masterApi.deleteCourseExamTemplate(row.examTemplate.course_id, row.examTemplate.id);
                                        setConfirmDelete(null);
                                        push('Đã xóa bài kiểm tra mẫu', row.title, 'info');
                                        reloadBoth();
                                      } catch (ex) {
                                        push('Không xóa được bài kiểm tra', errMsg(ex), 'error');
                                      }
                                    },
                                  });
                                }
                              }}
                              aria-label={`Xóa ${row.title}`}
                              title="Xóa"
                            >
                              <IconTrash size={15} />
                            </button>
                          </>
                        )}
                      </div>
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
            total={mergedRows.length}
            itemLabel={typeFilter === 'assignments' ? 'bài tập' : typeFilter === 'exam_templates' ? 'bài kiểm tra' : 'bài'}
            alwaysShow
            onChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </div>
      )}

      <AssignmentDetailModal
        assignment={
          detailAssignment
            ? assignmentsRes.data?.items.find((x) => x.id === detailAssignment.id) || detailAssignment
            : null
        }
        canEdit={Boolean(detailAssignment?.course_id && editableCourseIds.has(detailAssignment.course_id))}
        onClose={() => setDetailAssignment(null)}
        onOpenWorkflow={(assetId) => {
          const prevA = detailAssignment;
          setDetailAssignment(null);
          onOpenWorkflow(assetId, prevA ? () => setDetailAssignment(prevA) : undefined);
        }}
        onEdit={(item) => {
          setDetailAssignment(null);
          setEditingAssignment(item);
        }}
        onDelete={(item) => {
          setDetailAssignment(null);
          setConfirmDelete({
            title: `Xóa bài tập mẫu "${item.title}"?`,
            message: 'Bài tập mẫu sẽ bị xóa khỏi Kho giảng dạy.',
            onConfirm: async () => {
              try {
                await masterApi.deleteAssignmentBankItem(item.id);
                setConfirmDelete(null);
                push('Đã xóa bài tập mẫu', '', 'info');
                reloadBoth();
              } catch (ex) {
                push('Không xóa được bài tập mẫu', errMsg(ex), 'error');
              }
            },
          });
        }}
      />

      {detailExam && (
        <ExamTemplateDetailModal
          item={examsRes.data?.items.find((x) => x.id === detailExam.id) || detailExam}
          onClose={() => setDetailExam(null)}
          onEdit={() => {
            const target = detailExam;
            setDetailExam(null);
            setEditingExam(target);
          }}
          onDelete={() => {
            const target = detailExam;
            setDetailExam(null);
            setConfirmDelete({
              title: `Xóa bài kiểm tra "${target.title}"?`,
              message: 'Bài kiểm tra mẫu sẽ bị lưu trữ và không còn tự kế thừa vào các Lớp môn học mới.',
              onConfirm: async () => {
                try {
                  await masterApi.deleteCourseExamTemplate(target.course_id, target.id);
                  setConfirmDelete(null);
                  push('Đã xóa bài kiểm tra mẫu', target.title, 'info');
                  reloadBoth();
                } catch (ex) {
                  push('Không xóa được bài kiểm tra', errMsg(ex), 'error');
                }
              },
            });
          }}
          onOpenWorkflow={(assetId) => {
            const prevE = detailExam;
            setDetailExam(null);
            onOpenWorkflow(assetId, prevE ? () => setDetailExam(prevE) : undefined);
          }}
          onWorkflowAction={(action) => {
            setApproveExamTarget({ item: detailExam, action });
          }}
        />
      )}

      {(createAssignmentOpen || editingAssignment) && canCreateAny && (
        <CreateBankAssignmentModal
          options={
            editingAssignment
              ? lessonOptions.filter((o) => o.courseId === editingAssignment.course_id)
              : embeddedCourseId
                ? lessonOptions.filter((o) => o.courseId === embeddedCourseId)
                : lessonOptions
          }
          treeCourses={treeCourses}
          lockedCourseId={editingAssignment?.course_id || embeddedCourseId}
          defaultLessonId={editingAssignment?.lesson_id || defaultLessonId}
          existing={editingAssignment}
          onClose={() => {
            setCreateAssignmentOpen(false);
            setEditingAssignment(null);
          }}
          onSaved={() => {
            const wasEdit = Boolean(editingAssignment);
            setCreateAssignmentOpen(false);
            setEditingAssignment(null);
            push(wasEdit ? 'Đã cập nhật bài tập mẫu' : 'Đã thêm bài tập vào Kho giảng dạy', '', 'success');
            reloadBoth();
          }}
        />
      )}

      {(createExamOpen || editingExam) && canCreateAny && (
        <ExamTemplateFormModal
          options={
            editingExam
              ? lessonOptions.filter((o) => o.courseId === editingExam.course_id)
              : embeddedCourseId
                ? lessonOptions.filter((o) => o.courseId === embeddedCourseId)
                : lessonOptions
          }
          treeCourses={treeCourses}
          lockedCourseId={editingExam?.course_id || embeddedCourseId}
          defaultLessonId={editingExam?.lesson_id || defaultLessonId}
          existing={editingExam}
          onClose={() => {
            setCreateExamOpen(false);
            setEditingExam(null);
          }}
          onSaved={() => {
            const wasEdit = Boolean(editingExam);
            setCreateExamOpen(false);
            setEditingExam(null);
            push(wasEdit ? 'Đã cập nhật bài kiểm tra' : 'Đã thêm bài kiểm tra vào Kho giảng dạy', '', 'success');
            reloadBoth();
          }}
        />
      )}

      {approveExamTarget && (
        <ConfirmDialog
          title={
            approveExamTarget.action === 'APPROVE'
              ? `Đánh dấu chính thức bài kiểm tra "${approveExamTarget.item.title}"?`
              : `Chuyển bài kiểm tra "${approveExamTarget.item.title}" về bản nháp?`
          }
          message={
            approveExamTarget.action === 'APPROVE'
              ? 'Bài kiểm tra sẽ chuyển sang trạng thái Chính thức để sẵn sàng áp dụng cho các lớp môn học.'
              : 'Bài kiểm tra sẽ chuyển về trạng thái Bản nháp.'
          }
          confirmLabel={
            approvingExam
              ? 'Đang xử lý…'
              : approveExamTarget.action === 'APPROVE'
                ? 'Phê duyệt'
                : approveExamTarget.action === 'SUBMIT_REVIEW'
                  ? 'Đánh dấu chính thức'
                  : 'Trả về nháp'
          }
          onCancel={() => !approvingExam && setApproveExamTarget(null)}
          onConfirm={() => void confirmExamWorkflowAction()}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title={confirmDelete.title}
          message={confirmDelete.message}
          confirmLabel="Xác nhận xóa"
          danger
          onCancel={() => setConfirmDelete(null)}
          onConfirm={confirmDelete.onConfirm}
        />
      )}
    </div>
  );
};

const SUBMISSION_TYPE_OPTIONS: Array<{
  value: AssignmentSubmissionType;
  label: string;
  desc: string;
}> = [
  {
    value: 'ONLINE_DIRECT',
    label: 'Trực tiếp',
    desc: 'Học viên làm trực tiếp trên phần mềm, nộp bài và xem kết quả ngay.',
  },
  {
    value: 'MIXED',
    label: 'Tổng hợp',
    desc: 'Cho phép kết hợp viết bài trực tuyến, đính kèm liên kết và tệp.',
  },
  {
    value: 'TEXT',
    label: 'Văn bản',
    desc: 'Học viên nhập câu trả lời dạng văn bản trực tiếp trên hệ thống.',
  },
  {
    value: 'LINK',
    label: 'Liên kết',
    desc: 'Học viên nộp đường dẫn (Google Docs, Drive, GitHub, video…).',
  },
  {
    value: 'FILE',
    label: 'Tệp',
    desc: 'Học viên tải lên tệp bài làm (PDF, Word, ảnh, slide…).',
  },
];

const ASSIGNMENT_WIZARD_STEPS = [
  { id: 'info', title: 'Thông tin & Cấu hình' },
  { id: 'questions', title: 'Câu hỏi bài tập' },
];

const CreateBankAssignmentModal: React.FC<{
  options: LeafLessonOption[];
  treeCourses?: BankTreeCourse[];
  lockedCourseId?: string;
  defaultLessonId: string;
  existing?: AssignmentBankItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ options, treeCourses = [], lockedCourseId = '', defaultLessonId, existing, onClose, onSaved }) => {
  const existingAttachments = useMemo<BankQuestionAttachment[]>(
    () => extractBankQuestionAttachments(existing?.attachments),
    [existing]
  );

  const initialLessonId = existing?.lesson_id || defaultLessonId || options[0]?.lessonId || '';
  const initialTitle = existing?.title || '';
  const initialInstructions = existing?.instructions || '';
  const initialSubmissionType: AssignmentSubmissionType = existing?.submission_type || 'MIXED';
  const initialMaxScore = Number(existing?.max_score ?? 10);
  const initialDueAt = toDateTimeLocal(existing?.due_at);
  const initialMandatory = existing ? Boolean(existing.is_mandatory) : true;
  const initialOutcomes = existing?.outcome_ids || [];

  const [stepIndex, setStepIndex] = useState(0);
  const [lessonId, setLessonId] = useState(initialLessonId);
  const picked = options.find((o) => o.lessonId === lessonId) || options[0];
  const courseList = useMemo(() => {
    const map = new Map<string, { id: string; code: string; title: string }>();
    for (const o of options) {
      if (!map.has(o.courseId)) map.set(o.courseId, { id: o.courseId, code: o.courseCode, title: o.courseTitle });
    }
    return Array.from(map.values());
  }, [options]);

  const [title, setTitle] = useState(initialTitle);
  const [instructions, setInstructions] = useState(initialInstructions);
  const [submissionType, setSubmissionType] = useState<AssignmentSubmissionType>(initialSubmissionType);
  const [maxScore, setMaxScore] = useState(initialMaxScore);
  const [dueAt, setDueAt] = useState(initialDueAt);
  const [isMandatory, setIsMandatory] = useState(initialMandatory);
  const [selectedQuestions, setSelectedQuestions] = useState<BankQuestionAttachment[]>(existingAttachments);
  const [questionTab, setQuestionTab] = useState<'bank' | 'essay'>('bank');

  // Inline essay composer / editor state
  const [editingEssayIdx, setEditingEssayIdx] = useState<number | null>(null);
  const [essayPrompt, setEssayPrompt] = useState('');
  const [essayPoints, setEssayPoints] = useState('2');
  const [essaySampleAnswer, setEssaySampleAnswer] = useState('');
  const [questionNotice, setQuestionNotice] = useState<string | null>(null);

  const [outcomeIds, setOutcomeIds] = useState<string[]>(initialOutcomes);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [titleErr, setTitleErr] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const errSummaryRef = useRef<HTMLDivElement>(null);

  const isDirty = useMemo(() => {
    if (title !== initialTitle) return true;
    if (instructions !== initialInstructions) return true;
    if (submissionType !== initialSubmissionType) return true;
    if (Number(maxScore) !== initialMaxScore) return true;
    if (dueAt !== initialDueAt) return true;
    if (isMandatory !== initialMandatory) return true;
    if (lessonId !== initialLessonId) return true;
    if (outcomeIds.join('|') !== initialOutcomes.join('|')) return true;
    if (selectedQuestions.length !== existingAttachments.length) return true;
    return selectedQuestions.some((q, idx) => {
      const orig = existingAttachments[idx];
      return (
        !orig ||
        q.bank_question_id !== orig.bank_question_id ||
        q.points !== orig.points ||
        q.prompt !== orig.prompt ||
        (q.sample_answer || '') !== (orig.sample_answer || '')
      );
    });
  }, [
    title,
    initialTitle,
    instructions,
    initialInstructions,
    submissionType,
    initialSubmissionType,
    maxScore,
    initialMaxScore,
    dueAt,
    initialDueAt,
    isMandatory,
    initialMandatory,
    lessonId,
    initialLessonId,
    outcomeIds,
    initialOutcomes,
    selectedQuestions,
    existingAttachments,
  ]);

  const requestClose = () => {
    if (busy) return;
    if (confirmDiscardOpen) return;
    if (isDirty) {
      setConfirmDiscardOpen(true);
    } else {
      onClose();
    }
  };

  const focusErr = (msg: string) => {
    setErr(msg);
    requestAnimationFrame(() => {
      errSummaryRef.current?.focus();
    });
  };

  const round2 = (v: number) => Math.round(v * 100) / 100;
  const targetMaxScore = round2(Number(maxScore) || 0);
  const selectedPointsTotal = useMemo(
    () => round2(selectedQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0)),
    [selectedQuestions]
  );
  const nonEssayCount = useMemo(
    () => selectedQuestions.filter((q) => q.question_type !== 'SHORT_ANSWER').length,
    [selectedQuestions]
  );
  const pointsDiff = round2(targetMaxScore - selectedPointsTotal);
  const pointsMatched = selectedQuestions.length === 0 || Math.abs(pointsDiff) < 0.01;
  const activeSubMeta = SUBMISSION_TYPE_OPTIONS.find((o) => o.value === submissionType) || SUBMISSION_TYPE_OPTIONS[1];

  const handleLessonChange = (nextLessonId: string) => {
    const nextOption = options.find((o) => o.lessonId === nextLessonId);
    if (nextOption && picked && nextOption.courseId !== picked.courseId) {
      setSelectedQuestions((prev) => prev.filter((q) => q.kind === 'INLINE_ESSAY'));
      setOutcomeIds([]);
      setEditingEssayIdx(null);
    }
    setLessonId(nextLessonId);
  };

  const handleBankSelectionChange = (next: BankQuestionAttachment[]) => {
    setQuestionNotice(null);
    setSelectedQuestions(next);
    setEditingEssayIdx(null);
  };

  const resetEssayComposer = () => {
    setEditingEssayIdx(null);
    setEssayPrompt('');
    setEssayPoints('2');
    setEssaySampleAnswer('');
    setQuestionNotice(null);
  };

  const handleSaveInlineEssay = () => {
    const promptText = essayPrompt.trim();
    const pts = round2(Number(essayPoints));
    if (!promptText) {
      setQuestionNotice('Vui lòng nhập nội dung câu hỏi tự luận.');
      return;
    }
    if (!Number.isFinite(pts) || pts <= 0) {
      setQuestionNotice('Điểm câu hỏi tự luận phải lớn hơn 0.');
      return;
    }
    const sample = essaySampleAnswer.trim();
    if (editingEssayIdx !== null) {
      setSelectedQuestions((prev) =>
        prev.map((item, idx) =>
          idx === editingEssayIdx
            ? {
                ...item,
                prompt: promptText,
                points: pts,
                ...(sample ? { sample_answer: sample } : { sample_answer: undefined }),
              }
            : item
        )
      );
      resetEssayComposer();
      return;
    }
    const newItem: BankQuestionAttachment = {
      kind: 'INLINE_ESSAY',
      bank_question_id: `inline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      prompt: promptText,
      question_type: 'SHORT_ANSWER',
      points: pts,
      options: [],
      ...(sample ? { sample_answer: sample } : {}),
    };
    setSelectedQuestions((prev) => [...prev, newItem]);
    setEssayPrompt('');
    setEssaySampleAnswer('');
    setQuestionNotice(null);
  };

  const handleStartEditEssay = (idx: number) => {
    const item = selectedQuestions[idx];
    if (!item || item.kind !== 'INLINE_ESSAY') return;
    setQuestionTab('essay');
    setEditingEssayIdx(idx);
    setEssayPrompt(item.prompt);
    setEssayPoints(String(item.points));
    setEssaySampleAnswer(item.sample_answer || '');
    setQuestionNotice(null);
  };

  const handleMoveQuestion = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= selectedQuestions.length) return;
    setSelectedQuestions((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    if (editingEssayIdx === idx) setEditingEssayIdx(targetIdx);
    else if (editingEssayIdx === targetIdx) setEditingEssayIdx(idx);
  };

  const handleUpdateQuestionPoints = (idx: number, rawVal: string) => {
    const parsed = Number(rawVal);
    setQuestionNotice(null);
    setSelectedQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, points: Number.isFinite(parsed) && parsed >= 0 ? round2(parsed) : 0 } : q))
    );
  };

  const handleRemoveQuestion = (idx: number) => {
    setQuestionNotice(null);
    if (editingEssayIdx === idx) resetEssayComposer();
    else if (editingEssayIdx !== null && idx < editingEssayIdx) setEditingEssayIdx(editingEssayIdx - 1);
    setSelectedQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const distributeEvenly = (indices: number[], remainingPts: number) => {
    const totalCents = Math.round(remainingPts * 100);
    const count = indices.length;
    const baseCents = Math.floor(totalCents / count);
    const remainder = totalCents - baseCents * count;
    const map = new Map<number, number>();
    indices.forEach((qIdx, pos) => {
      const extra = pos >= count - remainder ? 1 : 0;
      map.set(qIdx, (baseCents + extra) / 100);
    });
    setSelectedQuestions((prev) =>
      prev.map((q, idx) => (map.has(idx) ? { ...q, points: map.get(idx)! } : q))
    );
  };

  const handleDistributePoints = (mode: 'non_essay' | 'all') => {
    setQuestionNotice(null);
    setErr(null);
    if (selectedQuestions.length === 0) return;
    if (targetMaxScore <= 0) {
      setQuestionNotice('Điểm tối đa phải lớn hơn 0 để chia đều điểm.');
      return;
    }
    if (mode === 'all' || nonEssayCount === 0) {
      distributeEvenly(
        selectedQuestions.map((_, idx) => idx),
        targetMaxScore
      );
      return;
    }
    const nonEssayIndices = selectedQuestions
      .map((q, idx) => (q.question_type !== 'SHORT_ANSWER' ? idx : -1))
      .filter((idx) => idx >= 0);
    const essaySum = round2(
      selectedQuestions
        .filter((q) => q.question_type === 'SHORT_ANSWER')
        .reduce((sum, q) => sum + (Number(q.points) || 0), 0)
    );
    const remaining = round2(targetMaxScore - essaySum);
    if (remaining <= 0) {
      setQuestionNotice(
        `Tổng điểm tự luận (${fmtScore(essaySum)}đ) đã bằng hoặc vượt Điểm tối đa (${fmtScore(targetMaxScore)}đ). Hãy dùng "Chia đều tất cả" hoặc tăng Điểm tối đa.`
      );
      return;
    }
    distributeEvenly(nonEssayIndices, remaining);
  };

  const handleSyncMaxScoreToTotal = () => {
    if (selectedPointsTotal <= 0) return;
    setMaxScore(selectedPointsTotal);
    setQuestionNotice(null);
    setErr(null);
  };

  const validateStep1 = (): boolean => {
    setErr(null);
    setTitleErr(null);
    if (!picked) {
      focusErr('Vui lòng chọn Bài học gắn kết ở mục Vị trí đề cương.');
      return false;
    }
    if (!title.trim()) {
      setTitleErr('Vui lòng nhập tên bài tập.');
      focusErr('Vui lòng nhập tên bài tập trước khi tiếp tục.');
      return false;
    }
    if (targetMaxScore <= 0) {
      focusErr('Điểm tối đa phải lớn hơn 0.');
      return false;
    }
    return true;
  };

  const saveAssignment = async () => {
    setErr(null);
    setTitleErr(null);
    if (!picked) {
      setStepIndex(0);
      focusErr('Vui lòng chọn Bài học gắn kết ở mục Vị trí đề cương.');
      return;
    }
    const errs: string[] = [];
    if (!title.trim()) {
      setTitleErr('Vui lòng nhập tên bài tập.');
      setStepIndex(0);
      errs.push('Vui lòng nhập tên bài tập.');
    }
    if (targetMaxScore <= 0) {
      setStepIndex(0);
      errs.push('Điểm tối đa phải lớn hơn 0.');
    }
    if (selectedQuestions.length > 0 && !pointsMatched) {
      setStepIndex(1);
      errs.push(
        `Tổng điểm các câu hỏi (${fmtScore(selectedPointsTotal)}đ) chưa khớp Điểm tối đa (${fmtScore(targetMaxScore)}đ).`
      );
    }
    const finalInstructions =
      instructions.trim() || (selectedQuestions.length > 0 ? 'Hoàn thành các câu hỏi trong bài tập.' : '');
    if (!finalInstructions) {
      setStepIndex(0);
      errs.push('Vui lòng nhập hướng dẫn làm bài hoặc thêm ít nhất 1 câu hỏi ở Bước 2.');
    }
    if (errs.length > 0) {
      focusErr(errs.join(' '));
      return;
    }
    setBusy(true);
    try {
      const payload = {
        course_id: picked.courseId,
        lesson_id: picked.lessonId,
        node_level: 'LESSON',
        title: title.trim(),
        instructions: finalInstructions,
        submission_type: submissionType,
        max_score: targetMaxScore || 10,
        due_at: fromDateTimeLocal(dueAt),
        relative_due_days: null,
        is_mandatory: isMandatory,
        attachments: selectedQuestions as unknown as Array<Record<string, unknown>>,
        outcome_ids: outcomeIds,
      };
      if (existing) {
        await masterApi.updateAssignmentBankItem(existing.id, payload);
      } else {
        await masterApi.createAssignmentBankItem(payload);
      }
      onSaved();
    } catch (ex) {
      focusErr(errMsg(ex));
      setBusy(false);
    }
  };

  const handleWizardNext = () => {
    if (stepIndex === 0) {
      if (validateStep1()) setStepIndex(1);
      return;
    }
    void saveAssignment();
  };

  const handleEssayKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSaveInlineEssay();
    }
  };

  return (
    <>
      <WizardSheetModal
        title={existing ? 'Chỉnh sửa bài tập mẫu' : 'Thêm bài tập vào Kho giảng dạy'}
        stepIndex={stepIndex}
        steps={ASSIGNMENT_WIZARD_STEPS}
        width={1280}
        busy={busy}
        onClose={requestClose}
        onBack={stepIndex > 0 ? () => { setErr(null); setStepIndex(0); } : undefined}
        onStepSelect={(idx) => {
          if (idx === stepIndex) return;
          if (idx < stepIndex || validateStep1()) {
            setErr(null);
            setStepIndex(idx);
          }
        }}
        onNext={handleWizardNext}
        nextLabel={stepIndex === 0 ? 'Tiếp tục: Câu hỏi' : existing ? 'Cập nhật bài tập' : 'Lưu bài tập'}
        onQuickFinish={stepIndex === 0 ? () => void saveAssignment() : undefined}
        quickFinishLabel={existing ? 'Lưu ngay' : 'Lưu nhanh'}
      >
        {err && (
          <div
            ref={errSummaryRef}
            tabIndex={-1}
            role="alert"
            className="m-semantic-notice"
            data-tone="danger"
          >
            <strong>Chưa thể lưu bài tập:</strong> {err}
          </div>
        )}

        {stepIndex === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {existing && (
              <div className="ab-wizard-info-note">
                Bạn đang chỉnh sửa <strong>bài tập mẫu trong Kho giảng dạy</strong>. Thay đổi sẽ cập nhật bản mẫu trong kho và áp dụng cho các lần gắn mới vào lớp học.
              </div>
            )}

            <CurriculumLocationCard
              courses={courseList}
              treeCourses={treeCourses}
              lessonOptions={options}
              courseId={picked?.courseId || lockedCourseId || ''}
              topicId={picked?.topicId || ''}
              chapterId={picked?.chapterId || ''}
              lessonId={picked?.lessonId || lessonId}
              hideCourseSelect={Boolean(lockedCourseId || existing)}
              requireLesson
              onChange={(next) => {
                if (next.lessonId) handleLessonChange(next.lessonId);
              }}
            />

            <div className="trn-doc-card">
              <Field label="Tên bài tập" required wide error={titleErr || undefined}>
                <input
                  className="t-input"
                  placeholder="Nhập tên bài tập…"
                  value={title}
                  autoFocus={!existing}
                  aria-invalid={Boolean(titleErr)}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (titleErr) setTitleErr(null);
                    if (err) setErr(null);
                  }}
                  required
                />
              </Field>

              <Field
                label="Hướng dẫn chi tiết cho học viên"
                required={selectedQuestions.length === 0}
                hint={
                  selectedQuestions.length > 0
                    ? 'Không bắt buộc khi đã gắn câu hỏi ở Bước 2.'
                    : 'Bắt buộc nếu bạn muốn lưu nhanh không kèm câu hỏi ngân hàng.'
                }
                wide
              >
                <LatexInputControl
                  as="textarea"
                  rows={3}
                  placeholder="Nhập yêu cầu và hướng dẫn làm bài cho học viên (hỗ trợ $...$ cho công thức LaTeX)…"
                  value={instructions}
                  onChange={(v) => {
                    setInstructions(v);
                    if (err) setErr(null);
                  }}
                  ariaLabel="Hướng dẫn chi tiết cho học viên"
                />
              </Field>
            </div>

            <div className="trn-doc-card">
              <span className="t-field__label" style={{ fontSize: 13.5 }}>
                Cấu hình nộp bài &amp; chấm điểm
              </span>

              <Field label="Hình thức nộp" hint={activeSubMeta.desc} asDiv wide>
                <SegmentedControl<AssignmentSubmissionType>
                  ariaLabel="Hình thức nộp bài"
                  size="sm"
                  value={submissionType}
                  onChange={setSubmissionType}
                  options={SUBMISSION_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                />
              </Field>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: 12,
                }}
              >
                <Field label="Điểm tối đa" required>
                  <NumberInput
                    min={1}
                    max={1000}
                    step="0.5"
                    allowDecimal
                    className="t-input tabular-nums"
                    value={maxScore}
                    onChange={(e) => setMaxScore(Number(e.target.value))}
                  />
                </Field>
                <Field
                  label="Hạn nộp (Ngày & giờ kết thúc)"
                  hint={
                    !dueAt && existing?.relative_due_days != null
                      ? `Đang dùng hạn tương đối +${existing.relative_due_days} ngày; chọn ngày giờ để đặt hạn cố định.`
                      : 'Để trống nếu không giới hạn thời gian nộp'
                  }
                >
                  <input
                    type="datetime-local"
                    className="t-input tabular-nums"
                    value={dueAt}
                    onChange={(e) => setDueAt(e.target.value)}
                  />
                </Field>
              </div>

              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  minHeight: 36,
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                <input
                  type="checkbox"
                  checked={isMandatory}
                  onChange={(e) => setIsMandatory(e.target.checked)}
                />
                <span>Bài tập bắt buộc hoàn thành (điều kiện dự thi)</span>
              </label>
            </div>

            <div className="trn-doc-card">
              <OutcomeMultiSelectField
                courseId={picked?.courseId}
                selectedIds={outcomeIds}
                onChange={setOutcomeIds}
              />
            </div>
          </div>
        )}

        {stepIndex === 1 && (
          <div className="ab-wizard-split">
            {/* Cột trái: Nguồn câu hỏi */}
            <div className="ab-wizard-pane">
              <div className="ab-wizard-pane__head">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                    Nguồn câu hỏi (tùy chọn)
                  </div>
                  <div className="t-small t-muted">
                    Chọn từ Ngân hàng câu hỏi hoặc soạn nhanh câu tự luận trực tiếp
                  </div>
                </div>
                <SegmentedControl<'bank' | 'essay'>
                  ariaLabel="Nguồn câu hỏi bài tập"
                  size="sm"
                  value={questionTab}
                  onChange={(next) => {
                    setQuestionTab(next);
                    setQuestionNotice(null);
                  }}
                  options={[
                    { value: 'bank', label: 'Ngân hàng câu hỏi' },
                    { value: 'essay', label: 'Tạo tự luận' },
                  ]}
                />
              </div>

              {questionTab === 'bank' ? (
                <BankQuestionPicker
                  embedded
                  fillHeight
                  courseId={picked?.courseId}
                  lessonId={picked?.lessonId}
                  selected={selectedQuestions}
                  onChange={handleBankSelectionChange}
                />
              ) : (
                <div className="em-assign-qbuilder__essay">
                  {editingEssayIdx !== null && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <Tone tone="info">Đang sửa Câu {editingEssayIdx + 1} (Tự luận trực tiếp)</Tone>
                      <Btn type="button" small variant="ghost" onClick={resetEssayComposer}>
                        Hủy sửa
                      </Btn>
                    </div>
                  )}
                  <LatexInputControl
                    as="textarea"
                    rows={4}
                    placeholder="Nhập nội dung câu hỏi tự luận (hỗ trợ $...$ cho công thức LaTeX)…"
                    value={essayPrompt}
                    onChange={setEssayPrompt}
                    ariaLabel="Nội dung câu hỏi tự luận"
                  />
                  <div className="em-assign-qbuilder__essay-row">
                    <NumberInput
                      min={0.25}
                      max={1000}
                      step="0.25"
                      allowDecimal
                      className="t-input tabular-nums"
                      style={{ width: 112 }}
                      value={essayPoints}
                      onChange={(e) => setEssayPoints(e.target.value)}
                      onKeyDown={handleEssayKeyDown}
                      placeholder="Điểm"
                      aria-label="Điểm câu tự luận"
                    />
                    <input
                      type="text"
                      className="t-input"
                      style={{ flex: '1 1 200px' }}
                      value={essaySampleAnswer}
                      onChange={(e) => setEssaySampleAnswer(e.target.value)}
                      onKeyDown={handleEssayKeyDown}
                      placeholder="Gợi ý chấm / Đáp án mẫu (tùy chọn)…"
                      aria-label="Gợi ý chấm hoặc đáp án mẫu"
                    />
                    <Btn
                      type="button"
                      small
                      variant="primary"
                      onClick={handleSaveInlineEssay}
                      icon={editingEssayIdx !== null ? <IconCheck size={14} /> : <IconPlus size={14} />}
                    >
                      {editingEssayIdx !== null ? 'Cập nhật câu' : 'Thêm câu'}
                    </Btn>
                  </div>
                  <div className="t-small t-muted">
                    Mẹo: Nhấn <kbd>Enter</kbd> ở ô điểm hoặc gợi ý chấm để thêm câu nhanh.
                  </div>
                </div>
              )}

              {questionNotice && (
                <div className="m-semantic-notice" data-tone="warning" style={{ padding: '8px 12px', fontSize: 12.5 }}>
                  {questionNotice}
                </div>
              )}
            </div>

            {/* Cột phải dính: Danh sách câu đã chọn & Cân bằng điểm */}
            <aside className="ab-wizard-selected" aria-label="Câu hỏi đã chọn">
              <div className="ab-wizard-selected__head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 14 }}>Đã chọn ({selectedQuestions.length} câu)</strong>
                  {selectedQuestions.length > 0 && (
                    <Tone tone={pointsMatched ? 'success' : 'warning'}>
                      {fmtScore(selectedPointsTotal)} / {fmtScore(targetMaxScore)}đ
                    </Tone>
                  )}
                </div>
                {selectedQuestions.length > 0 && (
                  <Btn
                    type="button"
                    small
                    variant="ghost"
                    onClick={() => {
                      setSelectedQuestions([]);
                      resetEssayComposer();
                    }}
                  >
                    Xóa hết
                  </Btn>
                )}
              </div>

              {selectedQuestions.length > 0 && (
                <div className="ab-wizard-selected__summary">
                  <ProgressMeter
                    value={selectedPointsTotal}
                    total={Math.max(0.01, targetMaxScore)}
                    label={`Tổng điểm ${fmtScore(selectedPointsTotal)} / ${fmtScore(targetMaxScore)}`}
                  />

                  {!pointsMatched && (
                    <div
                      className="m-semantic-notice"
                      data-tone="warning"
                      style={{ padding: '8px 10px', fontSize: 12 }}
                    >
                      {pointsDiff > 0
                        ? `Còn thiếu ${fmtScore(pointsDiff)}đ để khớp Điểm tối đa (${fmtScore(targetMaxScore)}đ).`
                        : `Vượt ${fmtScore(Math.abs(pointsDiff))}đ so với Điểm tối đa (${fmtScore(targetMaxScore)}đ).`}
                    </div>
                  )}

                  <div className="ab-wizard-score-actions">
                    {nonEssayCount > 0 && nonEssayCount < selectedQuestions.length && (
                      <Btn
                        type="button"
                        small
                        variant="secondary"
                        onClick={() => handleDistributePoints('non_essay')}
                        title="Chia đều điểm còn lại cho câu trắc nghiệm / không phải tự luận"
                      >
                        Chia đều ({nonEssayCount} câu)
                      </Btn>
                    )}
                    <Btn
                      type="button"
                      small
                      variant="secondary"
                      onClick={() => handleDistributePoints('all')}
                      title="Chia đều Điểm tối đa cho tất cả câu hỏi"
                    >
                      Chia đều tất cả
                    </Btn>
                    {!pointsMatched && selectedPointsTotal > 0 && (
                      <Btn
                        type="button"
                        small
                        variant="primary"
                        onClick={handleSyncMaxScoreToTotal}
                        title="Cập nhật Điểm tối đa của bài tập bằng tổng điểm các câu đang chọn"
                      >
                        Đặt tối đa = {fmtScore(selectedPointsTotal)}đ
                      </Btn>
                    )}
                  </div>
                </div>
              )}

              {selectedQuestions.length === 0 ? (
                <EmptyState
                  title="Chưa có câu hỏi nào"
                  text="Tick chọn câu bên trái hoặc tạo câu tự luận trực tiếp. Bạn vẫn có thể lưu bài tập chỉ với phần hướng dẫn."
                />
              ) : (
                <div className="ab-wizard-selected__list">
                  {selectedQuestions.map((qItem, idx) => {
                    const isEditingThis = editingEssayIdx === idx;
                    return (
                      <div
                        key={`${qItem.bank_question_id}-${idx}`}
                        className={`ab-wizard-qrow${isEditingThis ? ' is-editing' : ''}`}
                      >
                        <div className="ab-wizard-qrow__top">
                          <span className="ab-wizard-qrow__idx tabular-nums">Câu {idx + 1}</span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="ab-wizard-qrow__prompt">
                              <MathText text={qItem.prompt} />
                            </div>
                            <div className="ab-wizard-qrow__badges">
                              <span className="em-qbadge em-qbadge--type">
                                {qItem.kind === 'INLINE_ESSAY' ? 'Tự luận trực tiếp' : label('questionType', qItem.question_type)}
                              </span>
                              {qItem.sample_answer && (
                                <span className="t-small t-muted">Gợi ý: {qItem.sample_answer}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="ab-wizard-qrow__foot">
                          <div className="em-assign-qbuilder__pts-wrap">
                            <NumberInput
                              min={0}
                              max={1000}
                              step="0.25"
                              allowDecimal
                              className="t-input ab-wizard-qrow__pts tabular-nums"
                              value={qItem.points}
                              onChange={(e) => handleUpdateQuestionPoints(idx, e.target.value)}
                              aria-label={`Điểm Câu ${idx + 1}`}
                            />
                            <span className="t-small t-muted">điểm</span>
                          </div>

                          <div className="ab-wizard-qrow__ctrls">
                            <button
                              type="button"
                              className="t-icon-action"
                              disabled={idx === 0}
                              onClick={() => handleMoveQuestion(idx, -1)}
                              aria-label={`Đưa Câu ${idx + 1} lên`}
                              title="Đưa lên"
                            >
                              <IconArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action"
                              disabled={idx === selectedQuestions.length - 1}
                              onClick={() => handleMoveQuestion(idx, 1)}
                              aria-label={`Đưa Câu ${idx + 1} xuống`}
                              title="Đưa xuống"
                            >
                              <IconArrowDown size={13} />
                            </button>
                            {qItem.kind === 'INLINE_ESSAY' && (
                              <button
                                type="button"
                                className="t-icon-action"
                                onClick={() => handleStartEditEssay(idx)}
                                aria-label={`Sửa Câu ${idx + 1}`}
                                title="Sửa câu tự luận"
                              >
                                <IconEdit size={13} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              onClick={() => handleRemoveQuestion(idx)}
                              aria-label={`Bỏ Câu ${idx + 1}`}
                              title="Bỏ câu hỏi này"
                            >
                              <IconTrash size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </aside>
          </div>
        )}
      </WizardSheetModal>

      {confirmDiscardOpen && (
        <ConfirmDialog
          title="Bỏ thay đổi chưa lưu?"
          message="Các thông tin và câu hỏi bạn vừa chỉnh sửa sẽ không được lưu lại."
          confirmLabel="Bỏ thay đổi"
          danger
          onConfirm={() => {
            setConfirmDiscardOpen(false);
            onClose();
          }}
          onCancel={() => setConfirmDiscardOpen(false)}
        />
      )}
    </>
  );
};

interface AssignmentDetailModalProps {
  assignment: AssignmentBankItem | null;
  canEdit?: boolean;
  onClose: () => void;
  onOpenWorkflow?: (assetId: string) => void;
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
          text={q.question_type === 'FILL_BLANK' ? q.prompt.replace(/\[([^\]]+)\]/g, ' [ ___ ] ') : q.prompt}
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
            <div className="t-modal__title-wrap">
              <div className="t-modal__eyebrow">
                <Badge kind="bankScope" value={detail.bank_scope || 'TEACHING_BANK'} />
              </div>
              <h3 className="em-drawer__title">{detail.title}</h3>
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
                        <td className="num tabular-nums">{fmtScore(r.max_points)}</td>
                        <td className="t-small t-muted">{r.description || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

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

          {detail.updated_at && (
            <div className="t-small t-muted tabular-nums" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
              <span>Cập nhật: {fmtDateTime(detail.updated_at)}</span>
            </div>
          )}
        </div>

        <div className="em-drawer__foot">
          <div className="em-drawer__foot-group" />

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
            {!canEdit && !onOpenWorkflow && (
              <Btn small variant="secondary" onClick={onClose}>
                Đóng
              </Btn>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// =========================================================================
// NGÂN HÀNG BÀI KIỂM TRA (Kho giảng dạy — lấy câu hỏi từ Ngân hàng câu hỏi)
// =========================================================================

const EXAM_SCOPE_LABELS: Record<ExamScopeType, string> = {
  COURSE: 'Toàn môn học',
  TOPIC: 'Chủ đề',
  CHAPTER: 'Chương',
  LESSON: 'Bài học',
};

const EXAM_SCORING_LABELS: Record<ScoringPolicy, string> = {
  HIGHEST: 'Điểm cao nhất',
  LATEST: 'Lần làm gần nhất',
  AVERAGE: 'Trung bình cộng',
};

const EXAM_DIFFICULTY_LABELS: Record<string, string> = {
  EASY: 'Dễ',
  MEDIUM: 'Trung bình',
  HARD: 'Khó',
  VERY_HARD: 'Rất khó',
};

function getExamScopeBinding(item: CourseExamTemplateItem): { primary: string; secondary: string } {
  if (item.scope_type === 'LESSON') {
    return {
      primary: item.lesson_title || 'Theo bài học',
      secondary: ['Bài học', item.chapter_title || item.course_title].filter(Boolean).join(' · '),
    };
  }
  if (item.scope_type === 'CHAPTER') {
    return {
      primary: item.chapter_title || 'Theo chương',
      secondary: ['Chương', item.topic_title || item.course_title].filter(Boolean).join(' · '),
    };
  }
  if (item.scope_type === 'TOPIC') {
    return {
      primary: item.topic_title || 'Theo chủ đề',
      secondary: ['Chủ đề', item.course_title].filter(Boolean).join(' · '),
    };
  }
  return {
    primary: 'Toàn môn học',
    secondary: item.course_title || item.course_code || '',
  };
}

function getExamTemplateQuestionsCount(item: CourseExamTemplateItem): number {
  if (typeof item.questions_count === 'number') return item.questions_count;
  return Array.isArray(item.question_ids) ? item.question_ids.length : 0;
}


export const ExamTemplateDetailModal: React.FC<{
  item: CourseExamTemplateItem;
  canEdit?: boolean;
  onClose: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onOpenWorkflow?: (assetId: string) => void;
  onWorkflowAction?: (action: 'SUBMIT_REVIEW' | 'APPROVE' | 'RETURN_DRAFT') => void;
}> = ({ item, canEdit = true, onClose, onEdit, onDelete, onOpenWorkflow, onWorkflowAction }) => {
  const detailReq = useAsync(
    () => masterApi.getCourseExamTemplateDetail(item.course_id, item.id),
    [item.course_id, item.id]
  );

  useEffect(() => {
    lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const data: CourseExamTemplateDetail = detailReq.data || item;
  const wfStatus = data.workflow_status || 'DRAFT';
  const qCount = getExamTemplateQuestionsCount(data);
  const rawQuestions = Array.isArray(detailReq.data?.questions) ? detailReq.data!.questions! : [];
  const totalPoints = rawQuestions.reduce((sum, qItem) => sum + (Number(qItem.points) || 0), 0);
  const locationParts = [data.topic_title || '', data.chapter_title || '', data.lesson_title || ''].filter(Boolean);
  const fallbackLocation = data.course_title || data.course_code || '';

  return (
    <div
      className="em-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Chi tiết đề kiểm tra: ${data.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="em-drawer">
        <div className="em-drawer__head">
          <div className="em-drawer__head-top">
            <div className="t-modal__title-wrap">
              <div className="t-modal__eyebrow">
                <Badge kind="bankScope" value={data.bank_scope || 'TEACHING_BANK'} />
              </div>
              <h3 className="em-drawer__title">{data.title}</h3>
            </div>
            <button
              type="button"
              className="t-icon-btn t-modal__close t-icon-action--danger"
              onClick={onClose}
              aria-label="Đóng chi tiết đề kiểm tra"
            >
              <IconX size={18} />
            </button>
          </div>

          {(locationParts.length > 0 || fallbackLocation) && (
            <div className="em-drawer__location">
              {(locationParts.length > 0 ? locationParts : [fallbackLocation]).map((part, idx) => (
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
          <div>
            <div className="em-detail-sec-head">
              <span className="em-detail-sec-title">Thông tin bài kiểm tra</span>
              <div className="em-drawer__tags">
                <Badge kind="assetWorkflow" value={wfStatus} />
                <span className="em-qbadge em-qbadge--points tabular-nums">{data.time_limit_minutes} phút</span>
                <span className="em-qbadge em-qbadge--version tabular-nums">{qCount} câu</span>
                <span className="em-qbadge em-qbadge--type tabular-nums">Đạt {data.pass_score_pct}%</span>
              </div>
            </div>

            <div className="em-assign-meta-grid">
              <div className="em-assign-meta-item">
                <span className="em-assign-meta-label">Thời lượng</span>
                <span className="em-assign-meta-value tabular-nums">{data.time_limit_minutes} phút</span>
              </div>
              <div className="em-assign-meta-item">
                <span className="em-assign-meta-label">Số lượt làm tối đa</span>
                <span className="em-assign-meta-value tabular-nums">{data.max_attempts} lượt</span>
              </div>
              <div className="em-assign-meta-item">
                <span className="em-assign-meta-label">Cách tính điểm</span>
                <span className="em-assign-meta-value">{EXAM_SCORING_LABELS[data.scoring_policy] || 'Điểm cao nhất'}</span>
              </div>
              <div className="em-assign-meta-item">
                <span className="em-assign-meta-label">Tính chất</span>
                <span className="em-assign-meta-value">
                  {data.is_mandatory ? 'Bài kiểm tra bắt buộc' : 'Bài kiểm tra tự chọn'}
                </span>
              </div>
            </div>

            {Array.isArray(data.outcomes) && data.outcomes.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 }}>
                <span className="t-small t-muted" style={{ fontWeight: 600 }}>
                  Chuẩn đầu ra:
                </span>
                {data.outcomes.map((o) => (
                  <span key={o.id} className="em-qbadge em-qbadge--clo" title={o.title || o.name}>
                    {o.code ? `${o.code} - ` : ''}
                    {o.title || o.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {data.description && (
            <div>
              <div className="em-detail-sec-head">
                <span className="em-detail-sec-title">Mô tả / Hướng dẫn</span>
              </div>
              <div className="em-detail-prompt-box" style={{ whiteSpace: 'pre-wrap' }}>
                <MathText text={data.description} />
              </div>
            </div>
          )}

          <div>
            <div className="em-detail-sec-head">
              <span className="em-detail-sec-title">Nội dung câu hỏi trong bài kiểm tra ({rawQuestions.length})</span>
              <span className="em-detail-sec-meta tabular-nums">
                {rawQuestions.length > 0 ? `Tổng ${fmtScore(totalPoints)} điểm · ` : ''}
                {data.shuffle_questions ? 'Có xáo trộn câu hỏi' : 'Giữ nguyên thứ tự câu'}
              </span>
            </div>

            {detailReq.loading && rawQuestions.length === 0 ? (
              <Loading rows={3} />
            ) : detailReq.error ? (
              <ErrorState error={detailReq.error} onRetry={detailReq.reload} />
            ) : rawQuestions.length === 0 ? (
              <div className="em-detail-prompt-box t-small t-muted">
                Chưa có câu hỏi hiển thị chi tiết trong bài kiểm tra này.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {rawQuestions.map((qItem, idx) => {
                  const adapted: BankQuestionRow = {
                    id: qItem.id,
                    course_id: data.course_id,
                    course_code: data.course_code || '',
                    course_title: data.course_title || '',
                    topic_id: data.topic_id,
                    topic_title: data.topic_title || '',
                    chapter_id: data.chapter_id,
                    chapter_title: data.chapter_title || '',
                    lesson_id: data.lesson_id,
                    lesson_title: data.lesson_title || '',
                    subject: '',
                    question_type: qItem.question_type,
                    prompt: qItem.prompt,
                    options: (qItem.options || []).map((o, oi) => ({
                      id: String(o.id || oi),
                      text: String(o.text || ''),
                      is_correct: Boolean(o.is_correct),
                    })),
                    answer_key: (qItem.answer_key || {}) as BankQuestionRow['answer_key'],
                    points: Number(qItem.points || 1),
                    explanation: qItem.explanation || '',
                    difficulty: qItem.difficulty,
                    group_title: qItem.group_title || undefined,
                    child_questions: qItem.child_questions as BankQuestionRow['child_questions'],
                    media_url: qItem.media_url || undefined,
                    media_type: qItem.media_type || undefined,
                    media_items: qItem.media_items,
                    tags: [],
                    updated_at: data.updated_at,
                  };
                  return <AssignmentQuestionItemCard key={`${qItem.id}-${idx}`} q={adapted} index={idx} />;
                })}
              </div>
            )}
          </div>

          {(data.approved_by_name || data.updated_at) && (
            <div className="t-small t-muted tabular-nums" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
              {data.approved_by_name && data.approved_at && (
                <span>
                  Phê duyệt bởi <strong>{data.approved_by_name}</strong> lúc {fmtDateTime(data.approved_at)}
                </span>
              )}
              {data.updated_at && <span>Cập nhật: {fmtDateTime(data.updated_at)}</span>}
            </div>
          )}
        </div>

        <div className="em-drawer__foot">
          <div className="em-drawer__foot-group" />

          <div className="em-drawer__foot-group">
            {canEdit && data.can_edit && onDelete && (
              <Btn small variant="danger" onClick={onDelete}>
                Xóa
              </Btn>
            )}
            {canEdit && data.can_edit && onEdit && (
              <Btn small variant="secondary" onClick={onEdit}>
                Sửa
              </Btn>
            )}
            {canEdit && data.asset_id && onOpenWorkflow ? (
              <Btn
                small
                variant="primary"
                title="Trạng thái & Phiên bản"
                onClick={() => onOpenWorkflow(data.asset_id!)}
              >
                Trạng thái
              </Btn>
            ) : canEdit && onWorkflowAction ? (
              <>
                {data.can_edit && wfStatus === 'OFFICIAL' && (
                  <Btn small variant="secondary" onClick={() => onWorkflowAction('RETURN_DRAFT')}>
                    Chuyển về nháp
                  </Btn>
                )}
                {data.can_edit && wfStatus !== 'OFFICIAL' && (
                  <Btn small variant="primary" onClick={() => onWorkflowAction('APPROVE')}>
                    Đánh dấu chính thức
                  </Btn>
                )}
              </>
            ) : (
              <Btn small variant="secondary" onClick={onClose}>
                Đóng
              </Btn>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const ClassAssignmentDetailModal: React.FC<{
  assignmentId: string;
  onClose: () => void;
  onDelete?: () => void;
}> = ({ assignmentId, onClose, onDelete }) => {
  const detailReq = useAsync(async () => {
    const res = await masterApi.listAssignmentSubmissions(assignmentId);
    const a = res.assignment;
    const bankDetail = a.assignment_bank_item_id
      ? await masterApi.getAssignmentBankItem(a.assignment_bank_item_id).catch(() => null)
      : null;
    return { assignment: a, bankDetail };
  }, [assignmentId]);

  useEffect(() => {
    lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const a = detailReq.data?.assignment;
  const bankDetail = detailReq.data?.bankDetail;

  const questions = useMemo<BankQuestionRow[]>(() => {
    if (!a) return [];
    if (Array.isArray(bankDetail?.questions) && bankDetail.questions.length > 0) {
      return bankDetail.questions;
    }
    const fromBankAtts = extractBankQuestionAttachments(a.attachments).map((att) => ({
      id: att.bank_question_id,
      course_id: a.course_id,
      course_code: '',
      course_title: '',
      topic_id: a.topic_id,
      topic_title: a.topic_title || '',
      chapter_id: a.chapter_id,
      chapter_title: a.chapter_title || '',
      lesson_id: a.lesson_id,
      lesson_title: a.lesson_title || '',
      subject: '',
      question_type: att.question_type,
      prompt: att.prompt,
      options: att.options.map((o) => ({ id: o.id, text: o.text })),
      answer_key: att.sample_answer ? { sample_answer: att.sample_answer } : {},
      points: att.points,
      explanation: '',
      difficulty: 'MEDIUM' as QuestionDifficulty,
      tags: [],
      updated_at: a.updated_at,
    }));
    if (fromBankAtts.length > 0) return fromBankAtts;
    const inlineRows: BankQuestionRow[] = [];
    if (Array.isArray(a.attachments)) {
      a.attachments.forEach((raw, idx) => {
        if (!raw || typeof raw !== 'object') return;
        const kind = String((raw as { kind?: unknown }).kind || '');
        if (kind === 'INLINE_QUESTION' || kind === 'INLINE_ESSAY') {
          const rec = raw as Record<string, unknown>;
          const opts = Array.isArray(rec.options)
            ? rec.options.map((o, oi) => {
                const opt = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
                return {
                  id: String(opt.id ?? oi),
                  text: String(opt.text ?? ''),
                  is_correct: Boolean(opt.is_correct),
                };
              })
            : [];
          inlineRows.push({
            id: String(rec.id || `inline-${idx}`),
            course_id: a.course_id,
            course_code: '',
            course_title: '',
            topic_id: a.topic_id,
            topic_title: a.topic_title || '',
            chapter_id: a.chapter_id,
            chapter_title: a.chapter_title || '',
            lesson_id: a.lesson_id,
            lesson_title: a.lesson_title || '',
            subject: '',
            question_type: String(rec.question_type || 'ESSAY') as BankQuestionRow['question_type'],
            prompt: String(rec.prompt || rec.title || 'Câu hỏi'),
            options: opts,
            answer_key: (rec.answer_key && typeof rec.answer_key === 'object'
              ? rec.answer_key
              : rec.sample_answer
                ? { sample_answer: String(rec.sample_answer) }
                : {}) as BankQuestionRow['answer_key'],
            points: Number(rec.points ?? 1),
            explanation: String(rec.explanation || ''),
            difficulty: 'MEDIUM',
            tags: [],
            updated_at: a.updated_at,
          });
        }
      });
    }
    return inlineRows;
  }, [a, bankDetail]);

  const locationParts = a
    ? [a.topic_title || '', a.chapter_title || '', a.lesson_title || ''].filter(Boolean)
    : [];
  const dueText = a?.due_at ? fmtDateTime(a.due_at) : 'Không giới hạn';

  return (
    <div
      className="em-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={a ? `Chi tiết bài tập: ${a.title}` : 'Chi tiết bài tập'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="em-drawer">
        <div className="em-drawer__head">
          <div className="em-drawer__head-top">
            <div className="t-modal__title-wrap">
              {a && (
                <div className="t-modal__eyebrow">
                  <Badge kind="examStatus" value={a.status} />
                </div>
              )}
              <h3 className="em-drawer__title">{a ? a.title : 'Chi tiết bài tập'}</h3>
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
          {detailReq.loading && !a ? (
            <Loading rows={3} />
          ) : detailReq.error && !a ? (
            <ErrorState error={detailReq.error} onRetry={detailReq.reload} />
          ) : a ? (
            <>
              <div>
                <div className="em-detail-sec-head">
                  <span className="em-detail-sec-title">Thông tin bài tập</span>
                  <div className="em-drawer__tags">
                    <span className="em-qbadge em-qbadge--type">{label('submissionType', a.submission_type)}</span>
                    <span className="em-qbadge em-qbadge--points tabular-nums">{fmtScore(a.max_score)} điểm</span>
                    <span className="em-qbadge em-qbadge--version tabular-nums">{questions.length} câu</span>
                    <span className="em-qbadge em-qbadge--version tabular-nums">Đã nộp: {a.submissions_total}</span>
                  </div>
                </div>

                <div className="em-assign-meta-grid">
                  <div className="em-assign-meta-item">
                    <span className="em-assign-meta-label">Hình thức nộp</span>
                    <span className="em-assign-meta-value">{label('submissionType', a.submission_type)}</span>
                  </div>
                  <div className="em-assign-meta-item">
                    <span className="em-assign-meta-label">Hạn nộp</span>
                    <span className="em-assign-meta-value tabular-nums">{dueText}</span>
                  </div>
                  <div className="em-assign-meta-item">
                    <span className="em-assign-meta-label">Số lần nộp</span>
                    <span className="em-assign-meta-value tabular-nums">
                      Tối đa {a.max_attempts || 1} lần ({a.allow_resubmit ? 'Cho nộp lại' : 'Không nộp lại'})
                    </span>
                  </div>
                  <div className="em-assign-meta-item">
                    <span className="em-assign-meta-label">Trạng thái</span>
                    <span className="em-assign-meta-value">{label('examStatus', a.status)}</span>
                  </div>
                </div>

                {Array.isArray(a.outcomes) && a.outcomes.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 }}>
                    <span className="t-small t-muted" style={{ fontWeight: 600 }}>
                      Chuẩn đầu ra:
                    </span>
                    {a.outcomes.map((o) => (
                      <span key={o.id} className="em-qbadge em-qbadge--clo" title={o.title || o.name}>
                        {o.code ? `${o.code} - ` : ''}
                        {o.title || o.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {a.instructions && (
                <div>
                  <div className="em-detail-sec-head">
                    <span className="em-detail-sec-title">Hướng dẫn làm bài</span>
                  </div>
                  <div className="em-detail-prompt-box" style={{ whiteSpace: 'pre-wrap' }}>
                    <MathText text={a.instructions} />
                  </div>
                </div>
              )}

              {Array.isArray(a.rubric) && a.rubric.length > 0 && (
                <div>
                  <div className="em-detail-sec-head">
                    <span className="em-detail-sec-title">Tiêu chí chấm điểm ({a.rubric.length})</span>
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
                        {a.rubric.map((r, idx) => (
                          <tr key={idx}>
                            <td>
                              <strong>{r.criterion}</strong>
                            </td>
                            <td className="num tabular-nums">{fmtScore(r.max_points)}</td>
                            <td className="t-small t-muted">{r.description || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div>
                <div className="em-detail-sec-head">
                  <span className="em-detail-sec-title">Nội dung câu hỏi trong bài tập ({questions.length})</span>
                </div>
                {questions.length === 0 ? (
                  <div className="em-detail-prompt-box t-small t-muted">
                    Bài tập này chưa có câu hỏi đính kèm chi tiết.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {questions.map((q, idx) => (
                      <AssignmentQuestionItemCard key={`${q.id}-${idx}`} q={q} index={idx} />
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>

        <div className="em-drawer__foot">
          <div className="em-drawer__foot-group" />
          <div className="em-drawer__foot-group">
            {onDelete && (
              <Btn small variant="danger" onClick={onDelete}>
                Xóa
              </Btn>
            )}
            <Btn small variant="secondary" onClick={onClose}>
              Đóng
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ClassExamDetailModal: React.FC<{
  examId: string;
  onClose: () => void;
  onDelete?: () => void;
}> = ({ examId, onClose, onDelete }) => {
  const detailReq = useAsync(() => masterApi.getExam(examId), [examId]);

  useEffect(() => {
    lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const data = detailReq.data;
  const rawQuestions = Array.isArray(data?.questions) ? data.questions : [];
  const totalPoints = rawQuestions.reduce((sum, qItem) => sum + (Number(qItem.points) || 0), 0);
  const locationParts = data
    ? [data.topic_title || '', data.chapter_title || '', data.lesson_title || ''].filter(Boolean)
    : [];
  const scheduleText = data
    ? data.open_at || data.close_at
      ? `${data.open_at ? fmtDateTime(data.open_at) : 'Mở ngay'} → ${data.close_at ? fmtDateTime(data.close_at) : 'Không giới hạn'}`
      : 'Không giới hạn'
    : '—';

  return (
    <div
      className="em-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={data ? `Chi tiết bài kiểm tra: ${data.title}` : 'Chi tiết bài kiểm tra'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="em-drawer">
        <div className="em-drawer__head">
          <div className="em-drawer__head-top">
            <div className="t-modal__title-wrap">
              {data && (
                <div className="t-modal__eyebrow">
                  <Badge kind="examStatus" value={data.status} />
                </div>
              )}
              <h3 className="em-drawer__title">{data ? data.title : 'Chi tiết bài kiểm tra'}</h3>
            </div>
            <button
              type="button"
              className="t-icon-btn t-modal__close t-icon-action--danger"
              onClick={onClose}
              aria-label="Đóng chi tiết bài kiểm tra"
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
          {detailReq.loading && !data ? (
            <Loading rows={3} />
          ) : detailReq.error && !data ? (
            <ErrorState error={detailReq.error} onRetry={detailReq.reload} />
          ) : data ? (
            <>
              <div>
                <div className="em-detail-sec-head">
                  <span className="em-detail-sec-title">Thông tin bài kiểm tra</span>
                  <div className="em-drawer__tags">
                    <span className="em-qbadge em-qbadge--points tabular-nums">{data.time_limit_minutes} phút</span>
                    <span className="em-qbadge em-qbadge--version tabular-nums">{rawQuestions.length} câu</span>
                    <span className="em-qbadge em-qbadge--type tabular-nums">Đạt {data.pass_score_pct}%</span>
                  </div>
                </div>

                <div className="em-assign-meta-grid">
                  <div className="em-assign-meta-item">
                    <span className="em-assign-meta-label">Thời lượng</span>
                    <span className="em-assign-meta-value tabular-nums">{data.time_limit_minutes} phút</span>
                  </div>
                  <div className="em-assign-meta-item">
                    <span className="em-assign-meta-label">Số lượt làm tối đa</span>
                    <span className="em-assign-meta-value tabular-nums">{data.max_attempts} lượt</span>
                  </div>
                  <div className="em-assign-meta-item">
                    <span className="em-assign-meta-label">Cách tính điểm</span>
                    <span className="em-assign-meta-value">
                      {EXAM_SCORING_LABELS[data.scoring_policy] || 'Điểm cao nhất'}
                    </span>
                  </div>
                  <div className="em-assign-meta-item">
                    <span className="em-assign-meta-label">Thời gian mở / đóng</span>
                    <span className="em-assign-meta-value tabular-nums">{scheduleText}</span>
                  </div>
                </div>

                {Array.isArray(data.outcomes) && data.outcomes.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 }}>
                    <span className="t-small t-muted" style={{ fontWeight: 600 }}>
                      Chuẩn đầu ra:
                    </span>
                    {data.outcomes.map((o) => (
                      <span key={o.id} className="em-qbadge em-qbadge--clo" title={o.title || o.name}>
                        {o.code ? `${o.code} - ` : ''}
                        {o.title || o.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {data.description && (
                <div>
                  <div className="em-detail-sec-head">
                    <span className="em-detail-sec-title">Mô tả / Hướng dẫn</span>
                  </div>
                  <div className="em-detail-prompt-box" style={{ whiteSpace: 'pre-wrap' }}>
                    <MathText text={data.description} />
                  </div>
                </div>
              )}

              <div>
                <div className="em-detail-sec-head">
                  <span className="em-detail-sec-title">Nội dung câu hỏi trong bài kiểm tra ({rawQuestions.length})</span>
                  <span className="em-detail-sec-meta tabular-nums">
                    {rawQuestions.length > 0 ? `Tổng ${fmtScore(totalPoints)} điểm · ` : ''}
                    {data.shuffle_questions ? 'Có xáo trộn câu hỏi' : 'Giữ nguyên thứ tự câu'}
                  </span>
                </div>

                {rawQuestions.length === 0 ? (
                  <div className="em-detail-prompt-box t-small t-muted">
                    Chưa có câu hỏi hiển thị chi tiết trong bài kiểm tra này.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {rawQuestions.map((qItem, idx) => {
                      const q = qItem.question || ({} as QuestionSpec);
                      const qWithDiff = q as QuestionSpec & { difficulty?: QuestionDifficulty };
                      const mergedAnswerKey = q.matching_data
                        ? { ...(q.answer_key || {}), ...q.matching_data }
                        : q.answer_key || {};
                      const adapted: BankQuestionRow = {
                        id: qItem.bank_question_id || qItem.id,
                        course_id: data.course_id,
                        course_code: '',
                        course_title: '',
                        topic_id: data.topic_id,
                        topic_title: data.topic_title || '',
                        chapter_id: data.chapter_id,
                        chapter_title: data.chapter_title || '',
                        lesson_id: data.lesson_id,
                        lesson_title: data.lesson_title || '',
                        subject: '',
                        question_type: q.question_type || 'SINGLE_CHOICE',
                        prompt: q.prompt || 'Câu hỏi',
                        options: (q.options || []).map((o, oi) => ({
                          id: String(o.id || oi),
                          text: String(o.text || ''),
                          is_correct: Boolean(o.is_correct),
                        })),
                        answer_key: mergedAnswerKey as BankQuestionRow['answer_key'],
                        points: Number(qItem.points ?? q.points ?? 1),
                        explanation: q.explanation || '',
                        difficulty: qWithDiff.difficulty || 'MEDIUM',
                        group_title: q.group_title || undefined,
                        child_questions: q.child_questions as BankQuestionRow['child_questions'],
                        media_url: q.media_url || undefined,
                        media_type: q.media_type || undefined,
                        media_items: q.media_items,
                        tags: [],
                        updated_at: data.updated_at,
                      };
                      return <AssignmentQuestionItemCard key={`${qItem.id}-${idx}`} q={adapted} index={idx} />;
                    })}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>

        <div className="em-drawer__foot">
          <div className="em-drawer__foot-group" />
          <div className="em-drawer__foot-group">
            {onDelete && (
              <Btn small variant="danger" onClick={onDelete}>
                Xóa
              </Btn>
            )}
            <Btn small variant="secondary" onClick={onClose}>
              Đóng
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
};

const EXAM_OPTION_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const EXAM_WIZARD_STEPS = [
  { id: 'info', title: 'Thông tin & Cấu hình' },
  { id: 'questions', title: 'Chọn câu hỏi' },
];

const ExamTemplateFormModal: React.FC<{
  options: LeafLessonOption[];
  treeCourses?: BankTreeCourse[];
  lockedCourseId?: string;
  defaultLessonId: string;
  existing: CourseExamTemplateItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ options, treeCourses = [], lockedCourseId = '', defaultLessonId, existing, onClose, onSaved }) => {
  const toast = useToast();
  const isEditing = Boolean(existing);
  const courseList = useMemo(() => {
    const map = new Map<string, { id: string; code: string; title: string }>();
    for (const o of options) {
      if (!map.has(o.courseId)) map.set(o.courseId, { id: o.courseId, code: o.courseCode, title: o.courseTitle });
    }
    return Array.from(map.values());
  }, [options]);

  const initialLessonId =
    (existing?.lesson_id && options.some((o) => o.lessonId === existing.lesson_id)
      ? existing.lesson_id
      : defaultLessonId && options.some((o) => o.lessonId === defaultLessonId)
        ? defaultLessonId
        : options[0]?.lessonId) || '';
  const initialTitle = existing?.title || '';
  const initialDescription = existing?.description || '';
  const initialQuestionIds = existing?.question_ids || [];
  const initialOutcomeIds = existing?.outcome_ids || [];
  const initialTimeLimit = String(existing?.time_limit_minutes ?? 45);
  const initialMaxAttempts = String(existing?.max_attempts ?? 3);
  const initialScoringPolicy: ScoringPolicy = existing?.scoring_policy || 'HIGHEST';
  const initialPassScore = String(existing?.pass_score_pct ?? 50);
  const initialShuffle = existing?.shuffle_questions ?? true;
  const initialMandatory = existing?.is_mandatory ?? true;

  const [stepIndex, setStepIndex] = useState(0);
  const [lessonId, setLessonId] = useState(initialLessonId);

  const activeLesson = useMemo(
    () => options.find((o) => o.lessonId === lessonId) || options[0] || null,
    [options, lessonId]
  );
  const courseId = activeLesson?.courseId || existing?.course_id || '';

  const [outcomeIds, setOutcomeIds] = useState<string[]>(initialOutcomeIds);
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>(initialQuestionIds);
  const [questionSearch, setQuestionSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'lesson'>('lesson');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [previewId, setPreviewId] = useState<string | null>(null);

  const [timeLimitMinutes, setTimeLimitMinutes] = useState(initialTimeLimit);
  const [maxAttempts, setMaxAttempts] = useState(initialMaxAttempts);
  const [scoringPolicy, setScoringPolicy] = useState<ScoringPolicy>(initialScoringPolicy);
  const [passScorePct, setPassScorePct] = useState(initialPassScore);
  const [shuffleQuestions, setShuffleQuestions] = useState(initialShuffle);
  const [isMandatory, setIsMandatory] = useState(initialMandatory);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [titleErr, setTitleErr] = useState<string | null>(null);
  const [questionsErr, setQuestionsErr] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const errSummaryRef = useRef<HTMLDivElement>(null);

  const isDirty = useMemo(() => {
    if (title !== initialTitle) return true;
    if (description !== initialDescription) return true;
    if (lessonId !== initialLessonId) return true;
    if (timeLimitMinutes !== initialTimeLimit) return true;
    if (maxAttempts !== initialMaxAttempts) return true;
    if (scoringPolicy !== initialScoringPolicy) return true;
    if (passScorePct !== initialPassScore) return true;
    if (shuffleQuestions !== initialShuffle) return true;
    if (isMandatory !== initialMandatory) return true;
    if (outcomeIds.join('|') !== initialOutcomeIds.join('|')) return true;
    if (selectedQuestionIds.join('|') !== initialQuestionIds.join('|')) return true;
    return false;
  }, [
    title,
    initialTitle,
    description,
    initialDescription,
    lessonId,
    initialLessonId,
    timeLimitMinutes,
    initialTimeLimit,
    maxAttempts,
    initialMaxAttempts,
    scoringPolicy,
    initialScoringPolicy,
    passScorePct,
    initialPassScore,
    shuffleQuestions,
    initialShuffle,
    isMandatory,
    initialMandatory,
    outcomeIds,
    initialOutcomeIds,
    selectedQuestionIds,
    initialQuestionIds,
  ]);

  const requestClose = () => {
    if (saving || confirmDiscardOpen) return;
    if (isDirty) setConfirmDiscardOpen(true);
    else onClose();
  };

  const questionsReq = useAsync(
    () =>
      courseId
        ? masterApi.listQuestionBank({
            course_id: courseId,
            bank_scope: 'TEACHING_BANK',
            page: 1,
            page_size: 200,
          })
        : Promise.resolve(null),
    [courseId]
  );

  const allBankQuestions = useMemo(
    () => (questionsReq.data?.items || []) as BankQuestionRow[],
    [questionsReq.data?.items]
  );

  const questionById = useMemo(() => {
    const map = new Map<string, BankQuestionRow>();
    for (const q of allBankQuestions) map.set(q.id, q);
    return map;
  }, [allBankQuestions]);

  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    for (const q of allBankQuestions) {
      if (q.question_type) set.add(q.question_type);
    }
    return Array.from(set);
  }, [allBankQuestions]);

  const lessonMatchCount = useMemo(() => {
    if (!activeLesson?.lessonId) return 0;
    return allBankQuestions.filter((q) => q.lesson_id === activeLesson.lessonId).length;
  }, [allBankQuestions, activeLesson?.lessonId]);

  const showScopeToggle = Boolean(
    activeLesson?.lessonId && lessonMatchCount > 0 && lessonMatchCount < allBankQuestions.length
  );
  const effectiveScopeFilter: 'all' | 'lesson' =
    showScopeToggle && scopeFilter === 'lesson' ? 'lesson' : 'all';

  const filteredQuestions = useMemo(() => {
    const needle = normalizeViText(questionSearch.trim());
    return allBankQuestions.filter((q) => {
      if (effectiveScopeFilter === 'lesson' && activeLesson?.lessonId && q.lesson_id !== activeLesson.lessonId) {
        return false;
      }
      if (difficultyFilter && q.difficulty !== difficultyFilter) return false;
      if (typeFilter && q.question_type !== typeFilter) return false;
      if (!needle) return true;
      return (
        normalizeViText(q.prompt || '').includes(needle) ||
        normalizeViText(q.lesson_title || '').includes(needle) ||
        normalizeViText(q.chapter_title || '').includes(needle)
      );
    });
  }, [allBankQuestions, effectiveScopeFilter, activeLesson?.lessonId, difficultyFilter, typeFilter, questionSearch]);

  const selectedQuestionsMeta = useMemo(() => {
    const picked: BankQuestionRow[] = [];
    let totalPoints = 0;
    const diffCounts: Record<string, number> = { EASY: 0, MEDIUM: 0, HARD: 0, VERY_HARD: 0 };
    for (const id of selectedQuestionIds) {
      const q = questionById.get(id);
      if (!q) continue;
      picked.push(q);
      totalPoints += Number(q.points) || 1;
      const d = q.difficulty || 'MEDIUM';
      diffCounts[d] = (diffCounts[d] || 0) + 1;
    }
    return {
      totalPoints: Math.round(totalPoints * 100) / 100,
      diffCounts,
      matchedCount: picked.length,
    };
  }, [questionById, selectedQuestionIds]);

  const passPctNum = Math.max(0, Math.min(100, Number(passScorePct) || 0));
  const passPointsApprox =
    selectedQuestionsMeta.totalPoints > 0
      ? Math.round(selectedQuestionsMeta.totalPoints * (passPctNum / 100) * 100) / 100
      : null;

  const focusErrorSummary = (msg: string) => {
    setFormErr(msg);
    requestAnimationFrame(() => {
      errSummaryRef.current?.focus();
    });
  };

  const handleLessonChange = (nextLessonId: string) => {
    const nextOption = options.find((o) => o.lessonId === nextLessonId);
    if (nextOption && nextOption.courseId !== courseId) {
      setSelectedQuestionIds([]);
      setOutcomeIds([]);
      setDifficultyFilter('');
      setTypeFilter('');
      setQuestionSearch('');
      setPreviewId(null);
    }
    setLessonId(nextLessonId);
  };

  const toggleQuestionId = (qId: string) => {
    setQuestionsErr(null);
    setFormErr(null);
    setSelectedQuestionIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    );
  };

  const handleMoveSelected = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= selectedQuestionIds.length) return;
    setSelectedQuestionIds((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    if (filteredQuestions.length === 0) return;
    setQuestionsErr(null);
    setFormErr(null);
    setSelectedQuestionIds((prev) => {
      const next = new Set(prev);
      for (const q of filteredQuestions) next.add(q.id);
      return Array.from(next);
    });
  };

  const handleClearFilters = () => {
    setQuestionSearch('');
    setDifficultyFilter('');
    setTypeFilter('');
    setScopeFilter('all');
  };

  const hasActiveQFilter = Boolean(questionSearch.trim() || difficultyFilter || typeFilter);

  const hasPreviewableDetail = (row: BankQuestionRow) =>
    Boolean(
      (row.options && row.options.length > 0) ||
        row.answer_key?.sample_answer ||
        row.answer_key?.boolean_answer !== undefined ||
        (row.answer_key?.accepted_texts && row.answer_key.accepted_texts.length > 0) ||
        row.explanation
    );

  const validateStep1 = (): boolean => {
    setFormErr(null);
    setTitleErr(null);
    if (!activeLesson || !courseId) {
      focusErrorSummary('Vui lòng chọn Bài học gắn kết ở mục Vị trí đề cương.');
      return false;
    }
    if (title.trim().length < 3) {
      setTitleErr('Tên bài kiểm tra cần tối thiểu 3 ký tự.');
      focusErrorSummary('Tên bài kiểm tra cần tối thiểu 3 ký tự.');
      return false;
    }
    if ((Number(timeLimitMinutes) || 0) < 1) {
      focusErrorSummary('Thời lượng làm bài phải tối thiểu 1 phút.');
      return false;
    }
    return true;
  };

  const saveExamTemplate = async () => {
    setFormErr(null);
    setTitleErr(null);
    setQuestionsErr(null);

    if (!activeLesson || !courseId) {
      setStepIndex(0);
      focusErrorSummary('Vui lòng chọn Bài học gắn kết ở mục Vị trí đề cương.');
      return;
    }
    const trimmedTitle = title.trim();
    const errs: string[] = [];
    if (trimmedTitle.length < 3) {
      setTitleErr('Tên bài kiểm tra cần tối thiểu 3 ký tự.');
      setStepIndex(0);
      errs.push('Tên bài kiểm tra cần tối thiểu 3 ký tự.');
    }
    if (selectedQuestionIds.length === 0) {
      setQuestionsErr('Vui lòng chọn ít nhất 1 câu hỏi từ Ngân hàng câu hỏi.');
      setStepIndex(1);
      errs.push('Chưa chọn câu hỏi nào cho bài kiểm tra.');
    }
    if (errs.length > 0) {
      focusErrorSummary(errs.join(' '));
      return;
    }

    const scopePayload = {
      scope_type: 'LESSON' as ExamScopeType,
      topic_id: activeLesson.topicId || null,
      chapter_id: activeLesson.chapterId || null,
      lesson_id: activeLesson.lessonId,
    };

    setSaving(true);
    try {
      if (isEditing && existing) {
        await masterApi.updateCourseExamTemplate(existing.course_id, existing.id, {
          title: trimmedTitle,
          description: description.trim(),
          ...scopePayload,
          paper_set_id: null,
          blueprint_id: null,
          question_ids: selectedQuestionIds,
          time_limit_minutes: Number(timeLimitMinutes) || 45,
          max_attempts: Number(maxAttempts) || 1,
          scoring_policy: scoringPolicy,
          pass_score_pct: Number(passScorePct) || 50,
          shuffle_questions: shuffleQuestions,
          is_mandatory: isMandatory,
          outcome_ids: outcomeIds,
        });
      } else {
        await masterApi.createCourseExamTemplate(courseId, {
          title: trimmedTitle,
          description: description.trim(),
          bank_scope: 'TEACHING_BANK',
          ...scopePayload,
          paper_set_id: null,
          blueprint_id: null,
          question_ids: selectedQuestionIds,
          time_limit_minutes: Number(timeLimitMinutes) || 45,
          max_attempts: Number(maxAttempts) || 1,
          scoring_policy: scoringPolicy,
          pass_score_pct: Number(passScorePct) || 50,
          shuffle_questions: shuffleQuestions,
          is_mandatory: isMandatory,
          outcome_ids: outcomeIds,
        });
      }
      onSaved();
    } catch (ex) {
      const msg = errMsg(ex);
      focusErrorSummary(msg);
      toast({ tone: 'error', title: 'Không lưu được bài kiểm tra', detail: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleWizardNext = () => {
    if (stepIndex === 0) {
      if (validateStep1()) setStepIndex(1);
      return;
    }
    void saveExamTemplate();
  };

  return (
    <>
      <WizardSheetModal
        title={isEditing ? 'Chỉnh sửa bài kiểm tra mẫu' : 'Tạo bài kiểm tra (Kho giảng dạy)'}
        stepIndex={stepIndex}
        steps={EXAM_WIZARD_STEPS}
        width={1280}
        busy={saving}
        onClose={requestClose}
        onBack={stepIndex > 0 ? () => { setFormErr(null); setStepIndex(0); } : undefined}
        onStepSelect={(idx) => {
          if (idx === stepIndex) return;
          if (idx < stepIndex || validateStep1()) {
            setFormErr(null);
            setStepIndex(idx);
          }
        }}
        onNext={handleWizardNext}
        nextLabel={stepIndex === 0 ? 'Tiếp tục: Chọn câu hỏi' : isEditing ? 'Lưu thay đổi' : 'Lưu bài kiểm tra'}
        onQuickFinish={stepIndex === 0 && selectedQuestionIds.length > 0 ? () => void saveExamTemplate() : undefined}
        quickFinishLabel="Lưu ngay"
      >
        {formErr && (
          <div
            ref={errSummaryRef}
            tabIndex={-1}
            role="alert"
            className="m-semantic-notice"
            data-tone="danger"
          >
            <strong>Chưa thể lưu bài kiểm tra:</strong> {formErr}
          </div>
        )}

        {stepIndex === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {isEditing && (
              <div className="ab-wizard-info-note">
                Bạn đang chỉnh sửa <strong>bài kiểm tra mẫu trong Kho giảng dạy</strong>. Thay đổi sẽ cập nhật bản mẫu trong kho và áp dụng cho các lần gắn mới vào lớp học.
              </div>
            )}

            <CurriculumLocationCard
              courses={courseList}
              treeCourses={treeCourses}
              lessonOptions={options}
              courseId={activeLesson?.courseId || lockedCourseId || ''}
              topicId={activeLesson?.topicId || ''}
              chapterId={activeLesson?.chapterId || ''}
              lessonId={activeLesson?.lessonId || lessonId}
              hideCourseSelect={Boolean(lockedCourseId || isEditing)}
              requireLesson
              onChange={(next) => {
                if (next.lessonId) handleLessonChange(next.lessonId);
              }}
            />

            <div className="trn-doc-card">
              <Field label="Tên bài kiểm tra" required wide error={titleErr || undefined}>
                <input
                  id="exam-tpl-title"
                  className="t-input"
                  value={title}
                  autoFocus={!isEditing}
                  aria-invalid={Boolean(titleErr)}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (titleErr) setTitleErr(null);
                    if (formErr) setFormErr(null);
                  }}
                  placeholder="Ví dụ: Kiểm tra nhanh 15 phút cuối bài"
                  required
                />
              </Field>

              <Field label="Mô tả / Hướng dẫn làm bài" wide>
                <textarea
                  className="t-input"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ghi chú phạm vi kiến thức, lưu ý làm bài hoặc quy chế…"
                />
              </Field>
            </div>

            <div className="trn-doc-card">
              <span className="t-field__label" style={{ fontSize: 13.5 }}>
                Cấu hình làm bài &amp; chấm điểm
              </span>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: 12,
                }}
              >
                <Field label="Thời lượng (phút)" required>
                  <NumberInput
                    min={1}
                    max={300}
                    allowDecimal={false}
                    className="t-input tabular-nums"
                    value={timeLimitMinutes}
                    onChange={(e) => setTimeLimitMinutes(e.target.value)}
                  />
                </Field>

                <Field label="Số lượt làm tối đa" required>
                  <NumberInput
                    min={1}
                    max={20}
                    allowDecimal={false}
                    className="t-input tabular-nums"
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(e.target.value)}
                  />
                </Field>

                <Field
                  label="Ngưỡng đạt (%)"
                  required
                  hint={
                    passPointsApprox !== null
                      ? `≈ ${fmtScore(passPointsApprox)} / ${fmtScore(selectedQuestionsMeta.totalPoints)} điểm`
                      : 'Tỷ lệ điểm tối thiểu để đạt'
                  }
                >
                  <NumberInput
                    min={0}
                    max={100}
                    allowDecimal={false}
                    className="t-input tabular-nums"
                    value={passScorePct}
                    onChange={(e) => setPassScorePct(e.target.value)}
                  />
                </Field>
              </div>

              <Field label="Cách tính điểm" asDiv wide>
                <SegmentedControl<ScoringPolicy>
                  ariaLabel="Cách tính điểm bài kiểm tra"
                  size="sm"
                  value={scoringPolicy}
                  onChange={setScoringPolicy}
                  options={[
                    { value: 'HIGHEST', label: 'Điểm cao nhất' },
                    { value: 'LATEST', label: 'Lần làm gần nhất' },
                    { value: 'AVERAGE', label: 'Trung bình cộng' },
                  ]}
                />
              </Field>

              <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', paddingTop: 2 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 36, cursor: 'pointer', fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => setShuffleQuestions(e.target.checked)}
                  />
                  <span>Xáo trộn thứ tự câu hỏi mỗi lần thi</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 36, cursor: 'pointer', fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={isMandatory}
                    onChange={(e) => setIsMandatory(e.target.checked)}
                  />
                  <span>Bài kiểm tra bắt buộc hoàn thành</span>
                </label>
              </div>
            </div>

            <div className="trn-doc-card">
              <OutcomeMultiSelectField courseId={courseId} selectedIds={outcomeIds} onChange={setOutcomeIds} />
            </div>
          </div>
        )}

        {stepIndex === 1 && (
          <div className="ab-wizard-split">
            {/* Cột trái: Ngân hàng câu hỏi */}
            <div className="ab-wizard-pane">
              <div className="ab-wizard-pane__head">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                    Ngân hàng câu hỏi <span style={{ color: 'var(--status-danger)' }}>*</span>
                  </div>
                  <div className="t-small t-muted tabular-nums">
                    Chọn ít nhất 1 câu hỏi cho bài kiểm tra · {Number(timeLimitMinutes) || 0} phút · Đạt {passPctNum}%
                  </div>
                </div>
                {filteredQuestions.length > 0 && (
                  <Btn type="button" small variant="secondary" onClick={handleSelectAllFiltered}>
                    Chọn đang lọc ({filteredQuestions.length})
                  </Btn>
                )}
              </div>

              <div className="ab-picker-toolbar">
                <div className="ab-picker-toolbar__row">
                  <div style={{ flex: '1 1 240px', minWidth: 200 }}>
                    <SearchInput
                      value={questionSearch}
                      onChange={setQuestionSearch}
                      placeholder="Tìm nội dung câu hỏi, tên bài..."
                    />
                  </div>
                </div>

                {(showScopeToggle || allBankQuestions.length > 0) && (
                  <div className="ab-picker-toolbar__row">
                    {showScopeToggle && (
                      <SegmentedControl<'lesson' | 'all'>
                        ariaLabel="Phạm vi câu hỏi"
                        size="sm"
                        value={effectiveScopeFilter}
                        onChange={setScopeFilter}
                        options={[
                          { value: 'lesson', label: `Bài đang chọn (${lessonMatchCount})` },
                          { value: 'all', label: `Cả môn (${allBankQuestions.length})` },
                        ]}
                      />
                    )}

                    <UiSelect
                      className="t-input"
                      style={{ width: 152 }}
                      value={difficultyFilter}
                      aria-label="Lọc theo mức độ khó"
                      onChange={(e) => setDifficultyFilter(e.target.value)}
                    >
                      <option value="">Tất cả mức độ</option>
                      <option value="EASY">Dễ</option>
                      <option value="MEDIUM">Trung bình</option>
                      <option value="HARD">Khó</option>
                      <option value="VERY_HARD">Rất khó</option>
                    </UiSelect>

                    {availableTypes.length > 1 && (
                      <UiSelect
                        className="t-input"
                        style={{ width: 172 }}
                        value={typeFilter}
                        aria-label="Lọc theo loại câu hỏi"
                        onChange={(e) => setTypeFilter(e.target.value)}
                      >
                        <option value="">Tất cả loại câu</option>
                        {availableTypes.map((qt) => (
                          <option key={qt} value={qt}>
                            {label('questionType', qt)}
                          </option>
                        ))}
                      </UiSelect>
                    )}

                    {hasActiveQFilter && (
                      <Btn type="button" small variant="ghost" onClick={handleClearFilters}>
                        Xóa lọc
                      </Btn>
                    )}
                  </div>
                )}
              </div>

              {questionsReq.loading && <Loading rows={3} />}
              {!questionsReq.loading && questionsReq.error && (
                <ErrorState error={questionsReq.error} onRetry={questionsReq.reload} />
              )}
              {!questionsReq.loading && !questionsReq.error && filteredQuestions.length === 0 && (
                <EmptyState
                  title="Chưa có câu hỏi phù hợp"
                  text={
                    hasActiveQFilter || effectiveScopeFilter === 'lesson'
                      ? 'Thử xóa bộ lọc hoặc chuyển sang "Cả môn" để xem thêm câu hỏi.'
                      : 'Hãy thêm câu hỏi vào Ngân hàng câu hỏi của môn học trước khi tạo bài kiểm tra.'
                  }
                  action={
                    hasActiveQFilter || (effectiveScopeFilter === 'lesson' && allBankQuestions.length > 0) ? (
                      <Btn type="button" small variant="secondary" onClick={handleClearFilters}>
                        Hiển thị tất cả câu hỏi
                      </Btn>
                    ) : undefined
                  }
                />
              )}
              {!questionsReq.loading && !questionsReq.error && filteredQuestions.length > 0 && (
                <div className="ab-picker-list ab-picker-list--fill">
                  {filteredQuestions.map((qItem) => {
                    const checked = selectedQuestionIds.includes(qItem.id);
                    const isPreviewOpen = previewId === qItem.id;
                    const canPreview = hasPreviewableDetail(qItem);
                    const correctIds = new Set(qItem.answer_key?.correct_option_ids || []);
                    return (
                      <div key={qItem.id} className={`ab-picker-item${checked ? ' is-selected' : ''}`}>
                        <div className="ab-picker-item__head">
                          <label className="ab-picker-item__label">
                            <input
                              type="checkbox"
                              className="ab-picker-item__check"
                              checked={checked}
                              onChange={() => toggleQuestionId(qItem.id)}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.45 }}>
                                <MathText text={qItem.prompt} />
                              </div>
                              <div className="ab-wizard-qrow__badges">
                                <span className="em-qbadge em-qbadge--type">
                                  {label('questionType', qItem.question_type)}
                                </span>
                                <span className="em-qbadge em-qbadge--diff" data-level={qItem.difficulty || 'MEDIUM'}>
                                  {EXAM_DIFFICULTY_LABELS[qItem.difficulty] || 'Trung bình'}
                                </span>
                                <span className="em-qbadge em-qbadge--points tabular-nums">
                                  {fmtScore(qItem.points || 1)} điểm
                                </span>
                                {effectiveScopeFilter === 'all' && showScopeToggle && qItem.lesson_title && (
                                  <span className="t-small t-muted" style={{ fontSize: 12 }}>
                                    · {qItem.lesson_title}
                                  </span>
                                )}
                              </div>
                            </div>
                          </label>
                          {canPreview && (
                            <button
                              type="button"
                              className={`ab-picker-item__preview-btn${isPreviewOpen ? ' is-open' : ''}`}
                              aria-expanded={isPreviewOpen}
                              aria-label={isPreviewOpen ? 'Ẩn xem nhanh đáp án' : 'Xem nhanh đáp án'}
                              title={isPreviewOpen ? 'Ẩn xem nhanh' : 'Xem nhanh đáp án'}
                              onClick={() => setPreviewId((prev) => (prev === qItem.id ? null : qItem.id))}
                            >
                              <IconEye size={15} />
                            </button>
                          )}
                        </div>

                        {isPreviewOpen && (
                          <div className="ab-picker-preview">
                            {qItem.options && qItem.options.length > 0 && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                {qItem.options.map((opt, idx) => {
                                  const isCorrect = correctIds.has(opt.id);
                                  const letter = EXAM_OPTION_LETTERS[idx] || String(idx + 1);
                                  return (
                                    <div
                                      key={opt.id || idx}
                                      className={`ab-picker-preview__opt${isCorrect ? ' is-correct' : ''}`}
                                    >
                                      <span style={{ flexShrink: 0, fontWeight: 700 }}>{letter}.</span>
                                      <span style={{ flex: 1, minWidth: 0 }}>
                                        <MathText text={opt.text} />
                                      </span>
                                      {isCorrect && <IconCheck size={13} />}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                            {qItem.answer_key?.boolean_answer !== undefined && (
                              <div className="ab-picker-preview__opt is-correct">
                                <span>Đáp án đúng: {qItem.answer_key.boolean_answer ? 'Đúng' : 'Sai'}</span>
                              </div>
                            )}
                            {qItem.answer_key?.accepted_texts && qItem.answer_key.accepted_texts.length > 0 && (
                              <div className="t-small" style={{ color: 'var(--text-secondary)' }}>
                                <strong>Đáp án chấp nhận:</strong> {qItem.answer_key.accepted_texts.join(' / ')}
                              </div>
                            )}
                            {qItem.answer_key?.sample_answer && (
                              <div className="t-small" style={{ color: 'var(--text-secondary)' }}>
                                <strong>Gợi ý đáp án:</strong> <MathText text={qItem.answer_key.sample_answer} />
                              </div>
                            )}
                            {qItem.explanation && (
                              <div className="t-small t-muted">
                                <strong>Giải thích:</strong> <MathText text={qItem.explanation} />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {questionsReq.data && questionsReq.data.total > allBankQuestions.length && (
                <div className="t-small t-muted tabular-nums">
                  Đang hiển thị {allBankQuestions.length} / {questionsReq.data.total} câu hỏi trong môn học. Dùng ô tìm kiếm hoặc bộ lọc để thu hẹp.
                </div>
              )}
            </div>

            {/* Cột phải: Câu hỏi đã chọn & Thống kê độ khó */}
            <aside className="ab-wizard-selected" aria-label="Danh sách câu hỏi đã chọn">
              <div className="ab-wizard-selected__head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 14.5 }}>Đã chọn ({selectedQuestionIds.length} câu)</strong>
                  {selectedQuestionsMeta.totalPoints > 0 && (
                    <Tone tone="info">{fmtScore(selectedQuestionsMeta.totalPoints)} điểm</Tone>
                  )}
                </div>
                {selectedQuestionIds.length > 0 && (
                  <Btn
                    type="button"
                    small
                    variant="ghost"
                    onClick={() => {
                      setSelectedQuestionIds([]);
                      setQuestionsErr(null);
                    }}
                  >
                    Xóa hết
                  </Btn>
                )}
              </div>

              {selectedQuestionsMeta.matchedCount > 0 && (
                <div className="ab-wizard-selected__summary">
                  <div className="ab-wizard-diff-strip tabular-nums">
                    <span>Cơ cấu:</span>
                    <span className="em-qbadge em-qbadge--diff" data-level="EASY">
                      Dễ {selectedQuestionsMeta.diffCounts.EASY || 0}
                    </span>
                    <span className="em-qbadge em-qbadge--diff" data-level="MEDIUM">
                      TB {selectedQuestionsMeta.diffCounts.MEDIUM || 0}
                    </span>
                    <span className="em-qbadge em-qbadge--diff" data-level="HARD">
                      Khó {(selectedQuestionsMeta.diffCounts.HARD || 0) + (selectedQuestionsMeta.diffCounts.VERY_HARD || 0)}
                    </span>
                    {passPointsApprox !== null && (
                      <span className="t-muted" style={{ marginLeft: 'auto' }}>
                        Đạt ≈ {fmtScore(passPointsApprox)}đ
                      </span>
                    )}
                  </div>
                </div>
              )}

              {questionsErr && (
                <div className="m-semantic-notice" data-tone="danger" style={{ padding: '8px 10px', fontSize: 12 }}>
                  {questionsErr}
                </div>
              )}

              {selectedQuestionIds.length === 0 ? (
                <EmptyState
                  title="Chưa có câu hỏi nào"
                  text="Tick chọn ít nhất 1 câu hỏi từ danh sách bên trái để hoàn thành bài kiểm tra."
                />
              ) : (
                <div className="ab-wizard-selected__list">
                  {selectedQuestionIds.map((qId, idx) => {
                    const qItem = questionById.get(qId);
                    return (
                      <div key={qId} className="ab-wizard-qrow">
                        <div className="ab-wizard-qrow__top">
                          <span className="ab-wizard-qrow__idx tabular-nums">Câu {idx + 1}</span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="ab-wizard-qrow__prompt">
                              {qItem ? <MathText text={qItem.prompt} /> : <span className="t-muted">Câu hỏi ({qId})</span>}
                            </div>
                            {qItem && (
                              <div className="ab-wizard-qrow__badges">
                                <span className="em-qbadge em-qbadge--type">
                                  {label('questionType', qItem.question_type)}
                                </span>
                                <span className="em-qbadge em-qbadge--diff" data-level={qItem.difficulty || 'MEDIUM'}>
                                  {EXAM_DIFFICULTY_LABELS[qItem.difficulty] || 'Trung bình'}
                                </span>
                                <span className="em-qbadge em-qbadge--points tabular-nums">
                                  {fmtScore(qItem.points || 1)} điểm
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="ab-wizard-qrow__foot">
                          <span className="t-small t-muted tabular-nums">
                            {qItem ? `${fmtScore(qItem.points || 1)} điểm` : 'Đang tải…'}
                          </span>
                          <div className="ab-wizard-qrow__ctrls">
                            <button
                              type="button"
                              className="t-icon-action"
                              disabled={idx === 0}
                              onClick={() => handleMoveSelected(idx, -1)}
                              aria-label={`Đưa Câu ${idx + 1} lên`}
                              title="Đưa lên"
                            >
                              <IconArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action"
                              disabled={idx === selectedQuestionIds.length - 1}
                              onClick={() => handleMoveSelected(idx, 1)}
                              aria-label={`Đưa Câu ${idx + 1} xuống`}
                              title="Đưa xuống"
                            >
                              <IconArrowDown size={13} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              onClick={() => toggleQuestionId(qId)}
                              aria-label={`Bỏ Câu ${idx + 1}`}
                              title="Bỏ câu hỏi này"
                            >
                              <IconTrash size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </aside>
          </div>
        )}
      </WizardSheetModal>

      {confirmDiscardOpen && (
        <ConfirmDialog
          title="Bỏ thay đổi chưa lưu?"
          message="Các thông tin và câu hỏi bạn vừa chỉnh sửa sẽ không được lưu lại."
          confirmLabel="Bỏ thay đổi"
          danger
          onConfirm={() => {
            setConfirmDiscardOpen(false);
            onClose();
          }}
          onCancel={() => setConfirmDiscardOpen(false)}
        />
      )}
    </>
  );
};
