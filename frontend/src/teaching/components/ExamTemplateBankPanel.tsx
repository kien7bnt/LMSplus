import React, { useEffect, useMemo, useState } from 'react';
import {
  BankQuestionRow,
  BankScope,
  BankTreeCourse,
  CourseExamTemplateItem,
  ExamBlueprintItem,
  ExamPaperSetItem,
  ExamScopeType,
  ScoringPolicy,
  masterApi,
} from '../api';
import { Btn,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  Pagination,
  SearchInput,
  Tone,
  errMsg,
  fmtDateTime,
  useAsync,
  useDebounced,
  useToast, UiSelect } from '../ui';
import { BankTreeSelectedNode } from './BankFolderTreeSidebar';
import { MathText } from './LatexSupport';
import { IconEdit, IconPlus, IconTrash } from './Icons';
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
      code: item.paper_set_code || 'Bộ đề chuẩn',
      title: item.paper_set_title || 'Bộ đề đã liên kết',
      status: item.paper_set_status || null,
    };
  }
  if (item.blueprint_id) {
    return {
      kindLabel: 'Ma trận đề',
      code: item.blueprint_code || 'Ma trận đề',
      title: item.blueprint_title || 'Ma trận sinh đề',
      status: item.blueprint_status || null,
    };
  }
  const count = Array.isArray(item.question_ids) ? item.question_ids.length : 0;
  return {
    kindLabel: 'Câu hỏi chọn lọc',
    code: `${count} câu`,
    title: 'Bộ câu hỏi từ ngân hàng',
    status: null,
  };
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
  const [editingItem, setEditingItem] = useState<CourseExamTemplateItem | null>(null);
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="em-toolbar">
        <div className="em-toolbar__row">
          {onOpenMobileTree && (
            <Btn small variant="secondary" className="em-mobile-tree-btn" onClick={onOpenMobileTree}>
              Đề cương
            </Btn>
          )}
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Tìm tên bài kiểm tra, mô tả..."
            />
          </div>
          <UiSelect
            className="t-select"
            style={{ width: 'auto', minWidth: 168 }}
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
          <div className="t-actions" style={{ marginLeft: 'auto' }}>
            <Btn
              small
              variant="primary"
              disabled={!selectedCourseCanEdit}
              onClick={() => setCreateOpen(true)}
             icon={<IconPlus size={14} />}>
              Thêm bài kiểm tra
            </Btn>
          </div>
        </div>
        <div className="t-small t-muted">
          {isExamVault
            ? 'Lưu bài kiểm tra đánh giá chuẩn (gắn Bộ đề gốc, Ma trận đề hoặc Câu hỏi Chính thức) để tự kế thừa khi mở Lớp môn học.'
            : 'Lưu bài kiểm tra luyện tập gắn với Môn học / Chủ đề / Chương / Bài học trong Kho Giảng dạy.'}
        </div>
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
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Bài kiểm tra</th>
                  <th>Môn học &amp; Đề cương</th>
                  <th>Nguồn đề</th>
                  <th>Cấu hình &amp; Chế độ</th>
                  <th className="actions">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((tpl) => {
                  const src = getSourceSummary(tpl);
                  const hierarchyParts = [tpl.topic_title, tpl.chapter_title, tpl.lesson_title].filter(Boolean);
                  return (
                    <tr key={tpl.id}>
                      <td style={{ minWidth: 150 }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                          <Tone tone={isExamVault ? 'info' : 'neutral'}>
                            {isExamVault ? 'Khảo thí' : 'Luyện tập'}
                          </Tone>
                          <Tone tone="muted">{SCOPE_LABELS[tpl.scope_type] || 'Bài kiểm tra'}</Tone>
                          {tpl.is_mandatory && <Tone tone="warning">Bắt buộc</Tone>}
                        </div>
                        <strong><MathText text={tpl.title} /></strong>
                        {tpl.description && (
                          <div className="t-small t-muted" style={{ marginTop: 2 }}>
                            <MathText text={tpl.description.slice(0, 90)} />
                          </div>
                        )}
                      </td>
                      <td className="t-small" style={{ minWidth: 120 }}>
                        <div>
                          <strong>{tpl.course_code || 'Môn học'}</strong>
                          {tpl.course_title ? ` — ${tpl.course_title}` : ''}
                        </div>
                        <div className="t-muted" style={{ marginTop: 2 }}>
                          {hierarchyParts.length > 0 ? hierarchyParts.join(' › ') : 'Áp dụng toàn môn học'}
                        </div>
                      </td>
                      <td className="t-small" style={{ minWidth: 120 }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span className="t-code-plain tabular-nums">{src.kindLabel}</span>
                          <span className="t-code-plain tabular-nums">{src.code}</span>
                          {src.status && (
                            <Tone tone={src.status === 'OFFICIAL' ? 'success' : 'warning'}>
                              {src.status === 'OFFICIAL' ? 'Chính thức' : 'Chưa chính thức'}
                            </Tone>
                          )}
                        </div>
                        <div className="t-muted" style={{ marginTop: 4 }}>{src.title}</div>
                      </td>
                      <td className="t-small tabular-nums" style={{ minWidth: 125 }}>
                        <div><strong>{tpl.time_limit_minutes}</strong> phút · {tpl.max_attempts} lượt · Đạt &ge; {tpl.pass_score_pct}%</div>
                        <div className="t-muted" style={{ marginTop: 2 }}>
                          {SCORING_LABELS[tpl.scoring_policy] || 'Điểm cao nhất'} · {tpl.shuffle_questions ? 'Có trộn câu' : 'Cố định'}
                        </div>
                        <div className="t-muted" style={{ marginTop: 2 }}>
                          {fmtDateTime(tpl.updated_at)}
                        </div>
                      </td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          {tpl.can_edit ? (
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
                          ) : (
                            <span className="t-small t-muted">Chỉ xem</span>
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
          <Btn variant="ghost" onClick={onClose}>Hủy</Btn>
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
            className="t-select"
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
            className="t-select"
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
              className="t-select"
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
              className="t-select"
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
              className="t-select"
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
            className="t-textarea"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ghi chú nội dung ôn tập, phạm vi kiến thức hoặc quy chế phòng thi..."
          />
        </Field>

        <div className="t-field t-field--wide">
          <span className="t-field__label">Nguồn câu hỏi / cấu trúc đề</span>
          <div className="em-segmented" role="tablist" aria-label="Chọn nguồn bài kiểm tra">
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'PAPER_SET'}
              className={`em-seg-pill ${sourceMode === 'PAPER_SET' ? 'is-active' : ''}`}
              onClick={() => setSourceMode('PAPER_SET')}
            >
              Bộ đề kiểm tra
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'BLUEPRINT'}
              className={`em-seg-pill ${sourceMode === 'BLUEPRINT' ? 'is-active' : ''}`}
              onClick={() => setSourceMode('BLUEPRINT')}
            >
              Ma trận đề thi
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'QUESTIONS'}
              className={`em-seg-pill ${sourceMode === 'QUESTIONS' ? 'is-active' : ''}`}
              onClick={() => setSourceMode('QUESTIONS')}
            >
              Chọn từ Ngân hàng câu hỏi
            </button>
          </div>
        </div>

        {sourceMode === 'PAPER_SET' && (
          <Field label="Chọn Bộ đề kiểm tra" required wide>
            <UiSelect
              className="t-select"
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
              className="t-select"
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
                        background: checked ? 'var(--edu-tint-primary)' : 'var(--bg-surface-subtle)',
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
                        <div className="t-small">
                          <strong><MathText text={qItem.prompt.slice(0, 140)} /></strong>
                        </div>
                        <div className="t-small t-muted" style={{ display: 'flex', gap: 8, marginTop: 2 }}>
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
            className="t-input"
            value={timeLimitMinutes}
            onChange={(e) => setTimeLimitMinutes(e.target.value)}
          />
        </Field>

        <Field label="Số lượt làm tối đa" required>
          <input
            type="number"
            min={1}
            max={20}
            className="t-input"
            value={maxAttempts}
            onChange={(e) => setMaxAttempts(e.target.value)}
          />
        </Field>

        <Field label="Cách tính điểm">
          <UiSelect
            className="t-select"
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
            className="t-input"
            value={passScorePct}
            onChange={(e) => setPassScorePct(e.target.value)}
          />
        </Field>

        <div className="t-field t-field--wide" style={{ flexDirection: 'row', gap: 20, flexWrap: 'wrap', paddingTop: 4 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={shuffleQuestions}
              onChange={(e) => setShuffleQuestions(e.target.checked)}
            />
            <span>Xáo trộn thứ tự câu hỏi mỗi lần thi</span>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32, cursor: 'pointer' }}>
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
