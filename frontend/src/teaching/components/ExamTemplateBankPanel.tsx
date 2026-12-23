import React, { useEffect, useMemo, useState } from 'react';
import {
  BankQuestionRow,
  BankScope,
  BankTreeCourse,
  CourseExamTemplateDetail,
  CourseExamTemplateItem,
  ExamBlueprintItem,
  ExamPaperSetItem,
  ExamScopeType,
  ScoringPolicy,
  masterApi,
} from '../api';
import {
  Badge,
  Btn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  Pagination,
  SearchInput,
  SegmentedControl,
  Tone,
  UiSelect,
  errMsg,
  fmtDateTime,
  label,
  useAsync,
  useDebounced,
  useToast,
} from '../ui';
import { BankTreeSelectedNode } from './BankFolderTreeSidebar';
import { MathText } from './LatexSupport';
import { IconCheck, IconEdit, IconEye, IconPlus, IconTrash } from './Icons';
import { OutcomeMultiSelectField } from './OutcomeHelpers';

const SCOPE_LABELS: Record<ExamScopeType, string> = {
  COURSE: 'Toàn môn học',
  TOPIC: 'Chủ đề',
  CHAPTER: 'Chương',
  LESSON: 'Bài học',
};

const SCORING_LABELS: Record<ScoringPolicy, string> = {
  HIGHEST: 'Điểm cao nhất',
  LATEST: 'Lần làm gần nhất',
  AVERAGE: 'Trung bình cộng',
};

const DIFFICULTY_LABELS: Record<string, string> = {
  EASY: 'Dễ',
  MEDIUM: 'Trung bình',
  HARD: 'Khó',
  VERY_HARD: 'Rất khó',
};

type SourceMode = 'PAPER_SET' | 'BLUEPRINT' | 'QUESTIONS';

export interface ExamTemplateBankPanelProps {
  bankScope: BankScope;
  courses: BankTreeCourse[];
  selectedNode: BankTreeSelectedNode;
  onOpenMobileTree?: () => void;
  reloadNonce?: number;
  onChanged?: () => void;
  onTotalChange?: (total: number) => void;
}

function getSourceSummary(item: CourseExamTemplateItem) {
  if (item.paper_set_id) {
    return {
      kindLabel: 'Bộ đề chuẩn',
      code: item.paper_set_code || '',
      title: item.paper_set_title || 'Bộ đề đã liên kết',
      status: item.paper_set_status || null,
    };
  }
  if (item.blueprint_id) {
    return {
      kindLabel: 'Ma trận đề',
      code: item.blueprint_code || '',
      title: item.blueprint_title || 'Ma trận sinh đề',
      status: item.blueprint_status || null,
    };
  }
  return {
    kindLabel: 'Câu hỏi chọn lọc',
    code: '',
    title: 'Câu hỏi từ ngân hàng',
    status: null,
  };
}

function getQuestionsCount(item: CourseExamTemplateItem): number {
  if (typeof item.questions_count === 'number') return item.questions_count;
  if (item.paper_set_id) return Number(item.paper_set_total_questions || 0);
  if (item.blueprint_id) return Number(item.blueprint_total_questions || 0);
  return Array.isArray(item.question_ids) ? item.question_ids.length : 0;
}

export const ExamTemplateBankPanel: React.FC<ExamTemplateBankPanelProps> = ({
  bankScope,
  courses,
  selectedNode,
  onOpenMobileTree,
  reloadNonce: externalReloadNonce = 0,
  onChanged,
  onTotalChange,
}) => {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const dq = useDebounced(search, 250);
  const [scopeFilter, setScopeFilter] = useState<'' | ExamScopeType>('');
  const [page, setPage] = useState(1);
  const [pageSizeState, setPageSizeState] = useState(20);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<CourseExamTemplateItem | null>(null);
  const [editingItem, setEditingItem] = useState<CourseExamTemplateItem | null>(null);
  const [approveTarget, setApproveTarget] = useState<{
    item: CourseExamTemplateItem;
    action: 'SUBMIT_REVIEW' | 'APPROVE' | 'RETURN_DRAFT';
  } | null>(null);
  const [approving, setApproving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CourseExamTemplateItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const editableCourses = useMemo(() => courses.filter((c) => c.can_edit), [courses]);
  const selectedCourseCanEdit = useMemo(() => {
    if (selectedNode.level === 'ALL') return editableCourses.length > 0;
    const found = courses.find((c) => c.id === selectedNode.courseId);
    return Boolean(found?.can_edit);
  }, [courses, editableCourses.length, selectedNode]);

  const listReq = useAsync(
    () =>
      masterApi.listBankExamTemplates({
        bank_scope: bankScope,
        course_id: selectedNode.level !== 'ALL' ? selectedNode.courseId : undefined,
        topic_id: selectedNode.level === 'TOPIC' ? selectedNode.topicId : undefined,
        chapter_id: selectedNode.level === 'CHAPTER' ? selectedNode.chapterId : undefined,
        lesson_id: selectedNode.level === 'LESSON' ? selectedNode.lessonId : undefined,
        scope_type: scopeFilter || undefined,
        q: dq.trim() || undefined,
        page,
        page_size: pageSizeState,
      }),
    [bankScope, selectedNode, scopeFilter, dq, page, pageSizeState, reloadNonce, externalReloadNonce]
  );

  useEffect(() => {
    setPage(1);
  }, [bankScope, selectedNode, scopeFilter, dq]);

  useEffect(() => {
    if (typeof listReq.data?.total === 'number') {
      onTotalChange?.(listReq.data.total);
    }
  }, [listReq.data?.total, onTotalChange]);

  const items = listReq.data?.items || [];
  const total = listReq.data?.total || 0;
  const pageSize = listReq.data?.page_size || pageSizeState;

  const isExamVault = bankScope === 'EXAM_BANK';

  const scopeHeading = useMemo(() => {
    if (selectedNode.level === 'ALL') {
      return isExamVault
        ? 'Tất cả bài kiểm tra Kho Khảo thí'
        : 'Tất cả bài kiểm tra Kho Giảng dạy';
    }
    if (selectedNode.level === 'COURSE') {
      return `Tất cả bài kiểm tra môn ${selectedNode.title}`;
    }
    return selectedNode.title;
  }, [selectedNode, isExamVault]);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await masterApi.deleteCourseExamTemplate(deleteTarget.course_id, deleteTarget.id);
      toast({ tone: 'info', title: 'Đã xóa bài kiểm tra mẫu', detail: deleteTarget.title });
      setDeleteTarget(null);
      setReloadNonce((n) => n + 1);
      onChanged?.();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không xóa được bài kiểm tra', detail: errMsg(ex) });
    } finally {
      setDeleting(false);
    }
  };

  const confirmWorkflowAction = async () => {
    if (!approveTarget) return;
    setApproving(true);
    try {
      const updated = await masterApi.approveCourseExamTemplate(
        approveTarget.item.course_id,
        approveTarget.item.id,
        approveTarget.action
      );
      const labelMsg =
        approveTarget.action === 'APPROVE'
          ? 'Đã phê duyệt bài kiểm tra'
          : approveTarget.action === 'SUBMIT_REVIEW'
            ? 'Đã gửi duyệt bài kiểm tra'
            : 'Đã trả bài kiểm tra về bản nháp';
      toast({ tone: 'success', title: labelMsg, detail: updated.title });
      setApproveTarget(null);
      setDetailItem(null);
      setReloadNonce((n) => n + 1);
      onChanged?.();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thực hiện được phê duyệt', detail: errMsg(ex) });
    } finally {
      setApproving(false);
    }
  };

  return (
    <div className="em-qb-main-card">
      <div className="em-qb-header">
        <div className="em-qb-header__title-wrap">
          {onOpenMobileTree && (
            <Btn small variant="secondary" className="em-mobile-tree-btn" onClick={onOpenMobileTree}>
              Đề cương ({selectedNode.level === 'ALL' ? 'Tất cả' : selectedNode.title})
            </Btn>
          )}
          <div style={{ minWidth: 0 }}>
            <h2 className="em-qb-heading">{scopeHeading}</h2>
            <p className="em-qb-subheading tabular-nums">
              {listReq.loading && items.length === 0 ? 'Đang tải…' : `Tổng ${total} bài kiểm tra`}
            </p>
          </div>
        </div>

        <div className="em-qb-toolbar-actions">
          <Btn
            small
            variant="primary"
            disabled={!selectedCourseCanEdit}
            onClick={() => setCreateOpen(true)}
            icon={<IconPlus size={14} />}
          >
            Thêm bài kiểm tra
          </Btn>
        </div>
      </div>

      <div className="em-qb-filters-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm tên bài kiểm tra, mô tả…"
          label="Tìm kiếm bài kiểm tra"
        />
        <UiSelect
          className="t-input"
          value={scopeFilter}
          onChange={(e) => setScopeFilter(e.target.value as '' | ExamScopeType)}
          aria-label="Lọc theo phạm vi áp dụng"
        >
          <option value="">Tất cả phạm vi</option>
          <option value="COURSE">Toàn môn học</option>
          <option value="TOPIC">Theo Chủ đề</option>
          <option value="CHAPTER">Theo Chương</option>
          <option value="LESSON">Theo Bài học</option>
        </UiSelect>
      </div>

      {listReq.loading && items.length === 0 && <Loading rows={4} />}
      {Boolean(listReq.error) && <ErrorState error={listReq.error} onRetry={listReq.reload} />}

      {!listReq.loading && !listReq.error && items.length === 0 && (
        <EmptyState
          title="Chưa có bài kiểm tra nào trong phạm vi này"
          text={
            isExamVault
              ? 'Nhấn "+ Thêm bài kiểm tra" để tạo đề kiểm tra chuẩn từ Bộ đề, Ma trận hoặc Câu hỏi Chính thức.'
              : 'Nhấn "+ Thêm bài kiểm tra" để tạo bài kiểm tra luyện tập cho nhánh đề cương đang chọn.'
          }
          action={
            selectedCourseCanEdit && (
              <Btn small variant="primary" onClick={() => setCreateOpen(true)} icon={<IconPlus size={14} />}>
                Tạo bài kiểm tra ngay
              </Btn>
            )
          }
        />
      )}

      {!listReq.error && items.length > 0 && (
        <div className={listReq.loading ? 'em-refreshing' : undefined}>
          <div className="t-table-card t-table-wrap">
            <table
              className="t-table t-sub-compact"
              style={{ tableLayout: 'fixed', width: '100%', minWidth: 1040 }}
            >
              <colgroup>
                <col style={{ width: '20%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '6%' }} />
                <col style={{ width: '6%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '13%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Tên bài kiểm tra</th>
                  <th>Nguồn câu hỏi / cấu trúc đề</th>
                  <th className="t-num-col">Thời lượng (phút)</th>
                  <th className="t-num-col">Số câu</th>
                  <th className="t-num-col">Số lượt</th>
                  <th className="t-num-col">Điểm đạt (%)</th>
                  <th>Tính chất</th>
                  <th>Trạng thái</th>
                  <th className="t-actions-col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((tpl) => {
                  const src = getSourceSummary(tpl);
                  const wfStatus = tpl.workflow_status || 'DRAFT';
                  const qCount = getQuestionsCount(tpl);
                  return (
                    <tr
                      key={tpl.id}
                      className="em-clickable-row"
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('button, a, input')) return;
                        setDetailItem(tpl);
                      }}
                    >
                      <td style={{ fontSize: 13 }}>
                        <div className="trn-cell-stack" style={{ gap: 2 }}>
                          <strong style={{ fontSize: 13 }}>
                            <MathText text={tpl.title} />
                          </strong>
                          <span className="t-muted" style={{ fontSize: 11 }}>
                            {SCOPE_LABELS[tpl.scope_type] || 'Bài kiểm tra'}
                          </span>
                        </div>
                      </td>
                      <td style={{ fontSize: 13 }}>
                        <div className="trn-cell-stack" style={{ gap: 2 }}>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
                            <span>{src.title}</span>
                          </div>
                          {src.status && (
                            <div style={{ marginTop: 2 }}>
                              <Tone tone={src.status === 'OFFICIAL' ? 'success' : 'warning'}>
                                {src.status === 'OFFICIAL' ? 'Chính thức' : 'Chưa chính thức'}
                              </Tone>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>
                        {tpl.time_limit_minutes}
                      </td>
                      <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>
                        {qCount}
                      </td>
                      <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>
                        {tpl.max_attempts}
                      </td>
                      <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>
                        {tpl.pass_score_pct}
                      </td>
                      <td style={{ fontSize: 13 }}>
                        {tpl.is_mandatory ? 'Bắt buộc' : 'Tự chọn'}
                      </td>
                      <td>
                        <Badge kind="assetWorkflow" value={wfStatus} />
                      </td>
                      <td className="t-actions-col" onClick={(e) => e.stopPropagation()}>
                        <div className="t-course-row-actions">
                          <button
                            type="button"
                            className="t-icon-action"
                            onClick={() => setDetailItem(tpl)}
                            aria-label={`Xem chi tiết bài kiểm tra ${tpl.title}`}
                            title="Xem chi tiết đề kiểm tra"
                          >
                            <IconEye size={15} />
                          </button>
                          {wfStatus !== 'OFFICIAL' && tpl.can_approve && (
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--success"
                              onClick={() => setApproveTarget({ item: tpl, action: 'APPROVE' })}
                              aria-label={`Phê duyệt bài kiểm tra ${tpl.title}`}
                              title="Phê duyệt bài kiểm tra"
                            >
                              <IconCheck size={15} />
                            </button>
                          )}
                          {tpl.can_edit && (
                            <>
                              <button
                                type="button"
                                className="t-icon-action"
                                onClick={() => setEditingItem(tpl)}
                                aria-label={`Chỉnh sửa mẫu bài kiểm tra ${tpl.title}`}
                                title="Chỉnh sửa mẫu bài kiểm tra"
                              >
                                <IconEdit size={15} />
                              </button>
                              <button
                                type="button"
                                className="t-icon-action t-icon-action--danger"
                                onClick={() => setDeleteTarget(tpl)}
                                aria-label={`Xóa mẫu bài kiểm tra ${tpl.title}`}
                                title="Xóa mẫu bài kiểm tra"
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
            total={total}
            itemLabel="bài kiểm tra"
            alwaysShow
            onChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSizeState(nextSize);
              setPage(1);
            }}
          />
        </div>
      )}

      {detailItem && (
        <ExamTemplateDetailModal
          item={detailItem}
          onClose={() => setDetailItem(null)}
          onEdit={() => {
            const target = detailItem;
            setDetailItem(null);
            setEditingItem(target);
          }}
          onWorkflowAction={(action) => {
            setApproveTarget({ item: detailItem, action });
          }}
        />
      )}

      {(createOpen || editingItem) && (
        <ExamTemplateFormModal
          bankScope={bankScope}
          courses={editableCourses}
          selectedNode={selectedNode}
          existing={editingItem}
          onClose={() => {
            setCreateOpen(false);
            setEditingItem(null);
          }}
          onSaved={() => {
            const wasEdit = Boolean(editingItem);
            setCreateOpen(false);
            setEditingItem(null);
            setReloadNonce((n) => n + 1);
            onChanged?.();
            toast({
              tone: 'success',
              title: wasEdit ? 'Đã cập nhật bài kiểm tra' : 'Đã thêm vào Ngân hàng bài kiểm tra',
            });
          }}
        />
      )}

      {approveTarget && (
        <ConfirmDialog
          title={
            approveTarget.action === 'APPROVE'
              ? `Phê duyệt bài kiểm tra "${approveTarget.item.title}"?`
              : approveTarget.action === 'SUBMIT_REVIEW'
                ? `Gửi duyệt bài kiểm tra "${approveTarget.item.title}"?`
                : `Trả bài kiểm tra "${approveTarget.item.title}" về bản nháp?`
          }
          message={
            approveTarget.action === 'APPROVE'
              ? 'Bài kiểm tra sẽ chuyển sang trạng thái Chính thức để sẵn sàng áp dụng cho các lớp môn học.'
              : approveTarget.action === 'SUBMIT_REVIEW'
                ? 'Bài kiểm tra sẽ chuyển sang trạng thái Chờ duyệt để bộ phận chuyên môn thẩm định.'
                : 'Bài kiểm tra sẽ chuyển về trạng thái Bản nháp để tiếp tục chỉnh sửa.'
          }
          confirmLabel={
            approving
              ? 'Đang xử lý…'
              : approveTarget.action === 'APPROVE'
                ? 'Phê duyệt'
                : approveTarget.action === 'SUBMIT_REVIEW'
                  ? 'Gửi duyệt'
                  : 'Trả về nháp'
          }
          onCancel={() => !approving && setApproveTarget(null)}
          onConfirm={() => void confirmWorkflowAction()}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Xóa bài kiểm tra "${deleteTarget.title}"?`}
          message="Bài kiểm tra mẫu sẽ bị lưu trữ và không còn tự kế thừa vào các Lớp môn học mới."
          confirmLabel={deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
          danger
          onCancel={() => !deleting && setDeleteTarget(null)}
          onConfirm={() => void confirmDelete()}
        />
      )}
    </div>
  );
};

const ExamTemplateDetailModal: React.FC<{
  item: CourseExamTemplateItem;
  onClose: () => void;
  onEdit: () => void;
  onWorkflowAction: (action: 'SUBMIT_REVIEW' | 'APPROVE' | 'RETURN_DRAFT') => void;
}> = ({ item, onClose, onEdit, onWorkflowAction }) => {
  const detailReq = useAsync(
    () => masterApi.getCourseExamTemplateDetail(item.course_id, item.id),
    [item.course_id, item.id]
  );
  const data: CourseExamTemplateDetail = detailReq.data || item;
  const src = getSourceSummary(data);
  const wfStatus = data.workflow_status || 'DRAFT';
  const qCount = getQuestionsCount(data);
  const questions = Array.isArray(detailReq.data?.questions) ? detailReq.data!.questions! : [];
  const blueprintRules = Array.isArray(detailReq.data?.blueprint_rules) ? detailReq.data!.blueprint_rules! : [];

  return (
    <Modal
      title={`Chi tiết đề kiểm tra: ${data.title}`}
      onClose={onClose}
      width={760}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>
            Đóng
          </Btn>
          <div style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
            {data.can_edit && wfStatus === 'DRAFT' && (
              <Btn variant="secondary" onClick={() => onWorkflowAction('SUBMIT_REVIEW')}>
                Gửi duyệt
              </Btn>
            )}
            {data.can_approve && wfStatus === 'OFFICIAL' && (
              <Btn variant="secondary" onClick={() => onWorkflowAction('RETURN_DRAFT')}>
                Trả về nháp
              </Btn>
            )}
            {data.can_approve && wfStatus !== 'OFFICIAL' && (
              <Btn variant="primary" icon={<IconCheck size={14} />} onClick={() => onWorkflowAction('APPROVE')}>
                Phê duyệt
              </Btn>
            )}
            {data.can_edit && (
              <Btn variant="secondary" icon={<IconEdit size={14} />} onClick={onEdit}>
                Chỉnh sửa
              </Btn>
            )}
          </div>
        </>
      }
    >
      <div className="t-info-grid t-info-grid--3">
        <div className="t-info-item">
          <span className="t-info-item__label">Trạng thái duyệt</span>
          <span className="t-info-item__value">
            <Badge kind="assetWorkflow" value={wfStatus} />
          </span>
        </div>
        <div className="t-info-item">
          <span className="t-info-item__label">Nguồn câu hỏi / cấu trúc đề</span>
          <span className="t-info-item__value" style={{ fontSize: 13 }}>
            {src.kindLabel}
            {src.code ? ` · ${src.code}` : ''}
          </span>
        </div>
        <div className="t-info-item">
          <span className="t-info-item__label">Phạm vi áp dụng</span>
          <span className="t-info-item__value" style={{ fontSize: 13 }}>
            {SCOPE_LABELS[data.scope_type] || 'Bài kiểm tra'}
          </span>
        </div>
        <div className="t-info-item">
          <span className="t-info-item__label">Thời lượng</span>
          <span className="t-info-item__value tabular-nums" style={{ fontSize: 13 }}>
            {data.time_limit_minutes} phút
          </span>
        </div>
        <div className="t-info-item">
          <span className="t-info-item__label">Số câu hỏi</span>
          <span className="t-info-item__value tabular-nums" style={{ fontSize: 13 }}>
            {qCount} câu
          </span>
        </div>
        <div className="t-info-item">
          <span className="t-info-item__label">Số lượt làm tối đa</span>
          <span className="t-info-item__value tabular-nums" style={{ fontSize: 13 }}>
            {data.max_attempts} lượt
          </span>
        </div>
        <div className="t-info-item">
          <span className="t-info-item__label">Điểm đạt</span>
          <span className="t-info-item__value tabular-nums" style={{ fontSize: 13 }}>
            {data.pass_score_pct}%
          </span>
        </div>
        <div className="t-info-item">
          <span className="t-info-item__label">Tính chất</span>
          <span className="t-info-item__value" style={{ fontSize: 13 }}>
            {data.is_mandatory ? 'Bắt buộc' : 'Tự chọn'}
          </span>
        </div>
        <div className="t-info-item">
          <span className="t-info-item__label">Cách tính điểm</span>
          <span className="t-info-item__value" style={{ fontSize: 13 }}>
            {SCORING_LABELS[data.scoring_policy] || 'Điểm cao nhất'}
          </span>
        </div>
      </div>

      {data.approved_by_name && data.approved_at && (
        <div className="t-muted" style={{ fontSize: 12 }}>
          Phê duyệt bởi <strong>{data.approved_by_name}</strong> lúc {fmtDateTime(data.approved_at)}
        </div>
      )}

      {data.description && (
        <div className="t-info-section">
          <strong style={{ fontSize: 13 }}>Mô tả / Hướng dẫn</strong>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
            <MathText text={data.description} />
          </div>
        </div>
      )}

      <div className="t-info-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 13 }}>
            {data.blueprint_id ? 'Cấu trúc ma trận đề' : `Danh sách câu hỏi (${questions.length})`}
          </strong>
          <span className="t-muted" style={{ fontSize: 11 }}>
            {data.shuffle_questions ? 'Có xáo trộn câu hỏi' : 'Giữ nguyên thứ tự câu'}
          </span>
        </div>

        {detailReq.loading && !detailReq.data ? (
          <Loading rows={3} />
        ) : detailReq.error ? (
          <ErrorState error={detailReq.error} onRetry={detailReq.reload} />
        ) : data.blueprint_id ? (
          blueprintRules.length === 0 ? (
            <p className="t-muted" style={{ margin: 0, fontSize: 12 }}>
              Liên kết ma trận <strong>{data.blueprint_title || data.blueprint_code}</strong> ({qCount} câu).
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {blueprintRules.map((rule, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface-subtle)',
                    fontSize: 13,
                  }}
                >
                  <span>
                    Quy tắc {idx + 1}: {rule.question_type ? label('questionType', rule.question_type) : 'Mọi dạng câu'}
                    {rule.difficulty ? ` · ${DIFFICULTY_LABELS[rule.difficulty] || rule.difficulty}` : ''}
                  </span>
                  <span className="tabular-nums t-muted" style={{ fontSize: 12 }}>
                    {rule.count || 0} câu {rule.points_each ? `× ${rule.points_each}đ` : ''}
                  </span>
                </div>
              ))}
            </div>
          )
        ) : questions.length === 0 ? (
          <p className="t-muted" style={{ margin: 0, fontSize: 12 }}>
            Chưa có câu hỏi hiển thị chi tiết.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto' }}>
            {questions.map((qItem, idx) => (
              <div
                key={`${qItem.id}-${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface-subtle)',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>
                    <strong className="tabular-nums">Câu {idx + 1}:</strong> <MathText text={qItem.prompt} />
                  </div>
                  <div className="t-muted" style={{ display: 'flex', gap: 8, marginTop: 4, fontSize: 11 }}>
                    <span>{label('questionType', qItem.question_type)}</span>
                    <span>·</span>
                    <span>{DIFFICULTY_LABELS[qItem.difficulty] || qItem.difficulty}</span>
                  </div>
                </div>
                <span className="tabular-nums" style={{ fontSize: 12, fontWeight: 600, flexShrink: 0 }}>
                  {qItem.points}đ
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};

interface ExamTemplateFormModalProps {
  bankScope: BankScope;
  courses: BankTreeCourse[];
  selectedNode: BankTreeSelectedNode;
  existing: CourseExamTemplateItem | null;
  onClose: () => void;
  onSaved: () => void;
}

const ExamTemplateFormModal: React.FC<ExamTemplateFormModalProps> = ({
  bankScope,
  courses,
  selectedNode,
  existing,
  onClose,
  onSaved,
}) => {
  const toast = useToast();
  const isEditing = Boolean(existing);

  const initialCourseId = useMemo(() => {
    if (existing?.course_id) return existing.course_id;
    if (selectedNode.level !== 'ALL') {
      const match = courses.find((c) => c.id === selectedNode.courseId);
      if (match) return match.id;
    }
    return courses[0]?.id || '';
  }, [courses, existing?.course_id, selectedNode]);

  const initialScopeType: ExamScopeType = useMemo(() => {
    if (existing?.scope_type) return existing.scope_type;
    if (selectedNode.level === 'LESSON') return 'LESSON';
    if (selectedNode.level === 'CHAPTER') return 'CHAPTER';
    if (selectedNode.level === 'TOPIC') return 'TOPIC';
    return 'COURSE';
  }, [existing?.scope_type, selectedNode]);

  const initialSourceMode: SourceMode = useMemo(() => {
    if (existing?.paper_set_id) return 'PAPER_SET';
    if (existing?.blueprint_id) return 'BLUEPRINT';
    if (existing && (existing.question_ids?.length || 0) > 0) return 'QUESTIONS';
    return bankScope === 'EXAM_BANK' ? 'PAPER_SET' : 'QUESTIONS';
  }, [bankScope, existing]);

  const [courseId, setCourseId] = useState(initialCourseId);
  const [outcomeIds, setOutcomeIds] = useState<string[]>(existing?.outcome_ids || []);
  const [scopeType, setScopeType] = useState<ExamScopeType>(initialScopeType);
  const [topicId, setTopicId] = useState(
    existing?.topic_id || (selectedNode.level === 'TOPIC' || selectedNode.level === 'CHAPTER' || selectedNode.level === 'LESSON' ? selectedNode.topicId || '' : '')
  );
  const [chapterId, setChapterId] = useState(
    existing?.chapter_id || (selectedNode.level === 'CHAPTER' || selectedNode.level === 'LESSON' ? selectedNode.chapterId : '')
  );
  const [lessonId, setLessonId] = useState(
    existing?.lesson_id || (selectedNode.level === 'LESSON' ? selectedNode.lessonId : '')
  );

  const [title, setTitle] = useState(existing?.title || '');
  const [description, setDescription] = useState(existing?.description || '');
  const [sourceMode, setSourceMode] = useState<SourceMode>(initialSourceMode);
  const [paperSetId, setPaperSetId] = useState(existing?.paper_set_id || '');
  const [blueprintId, setBlueprintId] = useState(existing?.blueprint_id || '');
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>(existing?.question_ids || []);
  const [questionSearch, setQuestionSearch] = useState('');

  const [timeLimitMinutes, setTimeLimitMinutes] = useState(String(existing?.time_limit_minutes ?? 45));
  const [maxAttempts, setMaxAttempts] = useState(String(existing?.max_attempts ?? (bankScope === 'EXAM_BANK' ? 1 : 3)));
  const [scoringPolicy, setScoringPolicy] = useState<ScoringPolicy>(existing?.scoring_policy || 'HIGHEST');
  const [passScorePct, setPassScorePct] = useState(String(existing?.pass_score_pct ?? 50));
  const [shuffleQuestions, setShuffleQuestions] = useState(existing?.shuffle_questions ?? true);
  const [isMandatory, setIsMandatory] = useState(existing?.is_mandatory ?? true);
  const [saving, setSaving] = useState(false);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === courseId) || null,
    [courses, courseId]
  );

  const topics = useMemo(() => selectedCourse?.topics || [], [selectedCourse]);
  const chapters = useMemo(() => {
    if (topicId) {
      return topics.find((t) => t.id === topicId)?.chapters || [];
    }
    return topics.flatMap((t) => t.chapters);
  }, [topics, topicId]);
  const lessons = useMemo(() => {
    if (chapterId) {
      return chapters.find((ch) => ch.id === chapterId)?.lessons || [];
    }
    return chapters.flatMap((ch) => ch.lessons);
  }, [chapters, chapterId]);

  const paperSetsReq = useAsync(
    () => (courseId ? masterApi.listPaperSets({ course_id: courseId }) : Promise.resolve({ items: [] as ExamPaperSetItem[] })),
    [courseId]
  );
  const blueprintsReq = useAsync(
    () => (courseId ? masterApi.listExamBlueprints(courseId) : Promise.resolve({ items: [] as ExamBlueprintItem[] })),
    [courseId]
  );
  const questionsReq = useAsync(
    () =>
      courseId && sourceMode === 'QUESTIONS'
        ? masterApi.listQuestionBank({
            course_id: courseId,
            bank_scope: bankScope,
            workflow_status: bankScope === 'EXAM_BANK' ? 'OFFICIAL' : undefined,
            page: 1,
            page_size: 100,
          })
        : Promise.resolve(null),
    [courseId, sourceMode, bankScope]
  );

  const filteredQuestions = useMemo(() => {
    const raw = (questionsReq.data?.items || []) as BankQuestionRow[];
    const needle = questionSearch.trim().toLowerCase();
    if (!needle) return raw;
    return raw.filter((q) => q.prompt.toLowerCase().includes(needle));
  }, [questionsReq.data?.items, questionSearch]);

  const handleCourseChange = (nextCourseId: string) => {
    setCourseId(nextCourseId);
    setTopicId('');
    setChapterId('');
    setLessonId('');
    setPaperSetId('');
    setBlueprintId('');
    setSelectedQuestionIds([]);
  };

  const toggleQuestionId = (qId: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId) {
      toast({ tone: 'error', title: 'Vui lòng chọn Môn học' });
      return;
    }
    if (title.trim().length < 3) {
      toast({ tone: 'error', title: 'Tên bài kiểm tra cần tối thiểu 3 ký tự' });
      return;
    }
    if (scopeType === 'TOPIC' && !topicId) {
      toast({ tone: 'error', title: 'Vui lòng chọn Chủ đề áp dụng' });
      return;
    }
    if (scopeType === 'CHAPTER' && !chapterId) {
      toast({ tone: 'error', title: 'Vui lòng chọn Chương áp dụng' });
      return;
    }
    if (scopeType === 'LESSON' && !lessonId) {
      toast({ tone: 'error', title: 'Vui lòng chọn Bài học áp dụng' });
      return;
    }

    if (sourceMode === 'PAPER_SET' && !paperSetId) {
      toast({ tone: 'error', title: 'Vui lòng chọn Bộ đề kiểm tra' });
      return;
    }
    if (sourceMode === 'BLUEPRINT' && !blueprintId) {
      toast({ tone: 'error', title: 'Vui lòng chọn Ma trận đề thi' });
      return;
    }
    if (sourceMode === 'QUESTIONS' && selectedQuestionIds.length === 0) {
      toast({ tone: 'error', title: 'Vui lòng chọn ít nhất 1 câu hỏi ngân hàng' });
      return;
    }

    const scopePayload = {
      scope_type: scopeType,
      topic_id: scopeType === 'COURSE' ? null : topicId || null,
      chapter_id: scopeType === 'CHAPTER' || scopeType === 'LESSON' ? chapterId || null : null,
      lesson_id: scopeType === 'LESSON' ? lessonId || null : null,
    };

    const sourcePayload =
      sourceMode === 'PAPER_SET'
        ? { paper_set_id: paperSetId, blueprint_id: null, question_ids: [] }
        : sourceMode === 'BLUEPRINT'
          ? { paper_set_id: null, blueprint_id: blueprintId, question_ids: [] }
          : { paper_set_id: null, blueprint_id: null, question_ids: selectedQuestionIds };

    setSaving(true);
    try {
      if (isEditing && existing) {
        await masterApi.updateCourseExamTemplate(existing.course_id, existing.id, {
          title: title.trim(),
          description: description.trim(),
          ...scopePayload,
          ...sourcePayload,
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
          title: title.trim(),
          description: description.trim(),
          bank_scope: bankScope,
          ...scopePayload,
          ...sourcePayload,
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
      toast({ tone: 'error', title: 'Không lưu được bài kiểm tra', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={
        isEditing
          ? 'Chỉnh sửa bài kiểm tra mẫu'
          : bankScope === 'EXAM_BANK'
            ? 'Tạo bài kiểm tra (Kho Khảo thí)'
            : 'Tạo bài kiểm tra luyện tập (Kho Giảng dạy)'
      }
      onClose={onClose}
      width={720}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={saving}>Hủy</Btn>
          <Btn
            type="submit"
            form="exam-template-bank-form"
            variant="primary"
            loading={saving}
          >
            {isEditing ? 'Lưu thay đổi' : 'Lưu bài kiểm tra'}
          </Btn>
        </>
      }
    >
      <form id="exam-template-bank-form" className="t-form-grid" onSubmit={(e) => void handleSubmit(e)}>
        <Field label="Môn học" required wide={!isEditing}>
          <UiSelect
            className="t-input"
            value={courseId}
            disabled={isEditing}
            onChange={(e) => handleCourseChange(e.target.value)}
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} - {c.title}
              </option>
            ))}
          </UiSelect>
        </Field>

        <Field label="Phạm vi gắn kết" required>
          <UiSelect
            className="t-input"
            value={scopeType}
            onChange={(e) => setScopeType(e.target.value as ExamScopeType)}
          >
            <option value="COURSE">Toàn môn học</option>
            <option value="TOPIC">Theo Chủ đề</option>
            <option value="CHAPTER">Theo Chương</option>
            <option value="LESSON">Theo Bài học</option>
          </UiSelect>
        </Field>

        {scopeType !== 'COURSE' && (
          <Field label="Chủ đề" required={scopeType === 'TOPIC'}>
            <UiSelect
              className="t-input"
              value={topicId}
              onChange={(e) => {
                setTopicId(e.target.value);
                setChapterId('');
                setLessonId('');
              }}
            >
              <option value="">-- Chọn Chủ đề --</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>{t.title}</option>
              ))}
            </UiSelect>
          </Field>
        )}

        {(scopeType === 'CHAPTER' || scopeType === 'LESSON') && (
          <Field label="Chương" required={scopeType === 'CHAPTER' || scopeType === 'LESSON'}>
            <UiSelect
              className="t-input"
              value={chapterId}
              onChange={(e) => {
                setChapterId(e.target.value);
                setLessonId('');
              }}
            >
              <option value="">-- Chọn Chương --</option>
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>{ch.title}</option>
              ))}
            </UiSelect>
          </Field>
        )}

        {scopeType === 'LESSON' && (
          <Field label="Bài học" required>
            <UiSelect
              className="t-input"
              value={lessonId}
              onChange={(e) => setLessonId(e.target.value)}
            >
              <option value="">-- Chọn Bài học --</option>
              {lessons.map((l) => (
                <option key={l.id} value={l.id}>{l.title}</option>
              ))}
            </UiSelect>
          </Field>
        )}

        <Field label="Tên bài kiểm tra" required wide>
          <input
            className="t-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ví dụ: Kiểm tra giữa kỳ Chương 1 & 2"
            required
          />
        </Field>

        <Field label="Mô tả / Hướng dẫn" wide>
          <textarea
            className="t-input"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ghi chú nội dung ôn tập, phạm vi kiến thức hoặc quy chế phòng thi..."
          />
        </Field>

        <div className="t-field t-field--wide" style={{ gap: 8 }}>
          <span className="t-field__label">Nguồn câu hỏi / cấu trúc đề</span>
          <SegmentedControl<SourceMode>
            ariaLabel="Chọn nguồn bài kiểm tra"
            value={sourceMode}
            onChange={setSourceMode}
            options={[
              { value: 'PAPER_SET', label: 'Bộ đề kiểm tra' },
              { value: 'BLUEPRINT', label: 'Ma trận đề thi' },
              { value: 'QUESTIONS', label: 'Chọn từ Ngân hàng câu hỏi' },
            ]}
          />
        </div>

        {sourceMode === 'PAPER_SET' && (
          <Field label="Chọn Bộ đề kiểm tra" required wide>
            <UiSelect
              className="t-input"
              value={paperSetId}
              onChange={(e) => setPaperSetId(e.target.value)}
            >
              <option value="">-- Chọn Bộ đề kiểm tra --</option>
              {(paperSetsReq.data?.items || []).map((ps) => (
                <option key={ps.id} value={ps.id}>
                  {ps.code} - {ps.title} ({ps.total_questions} câu - {ps.workflow_status === 'OFFICIAL' ? 'Chính thức' : 'Chưa chính thức'})
                </option>
              ))}
            </UiSelect>
          </Field>
        )}

        {sourceMode === 'BLUEPRINT' && (
          <Field label="Chọn Ma trận đề thi" required wide>
            <UiSelect
              className="t-input"
              value={blueprintId}
              onChange={(e) => setBlueprintId(e.target.value)}
            >
              <option value="">-- Chọn Ma trận đề thi --</option>
              {(blueprintsReq.data?.items || []).map((bp) => (
                <option key={bp.id} value={bp.id}>
                  {bp.code} - {bp.title} ({bp.total_questions} câu / {bp.total_points}đ)
                </option>
              ))}
            </UiSelect>
          </Field>
        )}

        {sourceMode === 'QUESTIONS' && (
          <div className="t-field t-field--wide" style={{ gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span className="t-field__label">
                Câu hỏi trong {bankScope === 'EXAM_BANK' ? 'Kho Khảo thí (Chính thức)' : 'Kho Giảng dạy'} ({selectedQuestionIds.length} đã chọn)
              </span>
              <input
                className="t-input"
                style={{ width: 240 }}
                value={questionSearch}
                onChange={(e) => setQuestionSearch(e.target.value)}
                placeholder="Lọc nhanh nội dung câu hỏi..."
              />
            </div>
            {questionsReq.loading && <Loading rows={3} />}
            {!questionsReq.loading && filteredQuestions.length === 0 && (
              <div className="m-semantic-notice" data-tone="warning">
                Chưa có câu hỏi phù hợp trong môn học này để chọn trực tiếp.
              </div>
            )}
            {filteredQuestions.length > 0 && (
              <div
                style={{
                  maxHeight: 220,
                  overflowY: 'auto',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  padding: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                {filteredQuestions.map((qItem) => {
                  const checked = selectedQuestionIds.includes(qItem.id);
                  return (
                    <label
                      key={qItem.id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 8,
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-sm)',
                        background: checked ? 'var(--brand-tint)' : 'var(--bg-surface-subtle)',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleQuestionId(qItem.id)}
                        style={{ marginTop: 3 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13 }}>
                          <strong><MathText text={qItem.prompt.slice(0, 140)} /></strong>
                        </div>
                        <div className="t-muted" style={{ display: 'flex', gap: 8, marginTop: 2, fontSize: 11 }}>
                          <span>{DIFFICULTY_LABELS[qItem.difficulty] || 'Trung bình'}</span>
                          <span>·</span>
                          <span className="tabular-nums">{qItem.points || 1}đ</span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <Field label="Thời lượng (phút)" required>
          <input
            type="number"
            min={1}
            max={300}
            className="t-input tabular-nums"
            value={timeLimitMinutes}
            onChange={(e) => setTimeLimitMinutes(e.target.value)}
          />
        </Field>

        <Field label="Số lượt làm tối đa" required>
          <input
            type="number"
            min={1}
            max={20}
            className="t-input tabular-nums"
            value={maxAttempts}
            onChange={(e) => setMaxAttempts(e.target.value)}
          />
        </Field>

        <Field label="Cách tính điểm">
          <UiSelect
            className="t-input"
            value={scoringPolicy}
            onChange={(e) => setScoringPolicy(e.target.value as ScoringPolicy)}
          >
            <option value="HIGHEST">Điểm cao nhất</option>
            <option value="LATEST">Lần làm gần nhất</option>
            <option value="AVERAGE">Trung bình cộng</option>
          </UiSelect>
        </Field>

        <Field label="Ngưỡng đạt (%)" required>
          <input
            type="number"
            min={0}
            max={100}
            className="t-input tabular-nums"
            value={passScorePct}
            onChange={(e) => setPassScorePct(e.target.value)}
          />
        </Field>

        <div className="t-field t-field--wide" style={{ flexDirection: 'row', gap: 20, flexWrap: 'wrap', paddingTop: 4 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32, cursor: 'pointer', fontSize: 13 }}>
            <input
              type="checkbox"
              checked={shuffleQuestions}
              onChange={(e) => setShuffleQuestions(e.target.checked)}
            />
            <span>Xáo trộn thứ tự câu hỏi mỗi lần thi</span>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32, cursor: 'pointer', fontSize: 13 }}>
            <input
              type="checkbox"
              checked={isMandatory}
              onChange={(e) => setIsMandatory(e.target.checked)}
            />
            <span>Bài kiểm tra bắt buộc hoàn thành</span>
          </label>
        </div>

        <div className="t-field--wide" style={{ gridColumn: '1 / -1' }}>
          <OutcomeMultiSelectField
            courseId={courseId}
            selectedIds={outcomeIds}
            onChange={setOutcomeIds}
          />
        </div>
      </form>
    </Modal>
  );
};
