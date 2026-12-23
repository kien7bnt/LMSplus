/**
 * Hệ thống Ngân hàng Học liệu & Kho Đề thi LMSPLUS:
 * - Ngân hàng Giảng dạy: đồng bộ từ Cây nội dung Môn học -> Chủ đề -> Chương -> Bài học.
 * - Kho Đề thi & Khảo thí: Câu hỏi thi chuẩn hóa (4 mức độ khó) + Ma trận đề thi + Quy trình duyệt đa cấp.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AssignmentBankItem,
  AssignmentSubmissionType,
  AssetWorkflowStatus,
  BankQuestionRow,
  BankResourceItem,
  BankScope,
  BankTreeCourse,
  CourseExamTemplateDetail,
  CourseExamTemplateItem,
  ExamScopeType,
  QuestionDifficulty,
  QuestionType,
  ScoringPolicy,
  masterApi,
  saveBlob,
  teachingApi,
} from '../../api';
import {
  BankQuestionAttachment,
  BankQuestionPicker,
  extractBankQuestionAttachments,
} from '../../components/BankQuestionPicker';
import {
  LatexInputControl,
  MathText,
} from '../../components/LatexSupport';
import { OutcomeMultiSelectField } from '../../components/OutcomeHelpers';
import {
  AssetDetailAndWorkflowModal,
  SimpleCourseOption,
  WorkflowConfigModal,
} from './BankWorkflowAndSharingPanels';
import { BankFolderTreeSidebar, BankTreeSelectedNode } from '../../components/BankFolderTreeSidebar';
import { QuestionBankEduMatePanel } from '../../components/QuestionBankEduMatePanel';
import { QuestionDesignerModal } from '../../components/QuestionDesignerModal';
import { QuestionDetailDrawer } from '../../components/QuestionDetailDrawer';
import { AssignmentDetailModal, getAssignmentQuestionCount } from '../../components/AssignmentDetailModal';
import { DuplicateScannerModal } from '../../components/DuplicateScannerModal';
import { QuickImportQuestionsModal } from '../../components/QuickImportQuestionsModal';
import { ExamBankWorkspace } from './ExamBankPanels';
import { Badge,
  Btn,
  CodeChip,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  FilterChipBar,
  Loading,
  MandatoryMark,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  SearchableSelect,
  SegmentedControl,
  Tabs,
  errMsg,
  fmtBytes,
  fmtDateTime,
  fmtScore,
  fromDateTimeLocal,
  label,
  toDateTimeLocal,
  useAsync,
  useDebounced,
  useToast, UiSelect } from '../../ui';
import {
  IconCheck,
  IconDownload,
  IconEdit,
  IconEye,
  IconHistory,
  IconPlus,
  IconTrash,
} from '../../components/Icons';

type LeafLessonOption = {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  topicId: string;
  topicTitle: string;
  chapterId: string;
  chapterTitle: string;
  lessonId: string;
  lessonTitle: string;
};

type SelectedNode = BankTreeSelectedNode;

export const BanksPage: React.FC<{ embeddedCourseId?: string; lockedScope?: BankScope }> = ({
  embeddedCourseId,
  lockedScope,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCourseId = embeddedCourseId || searchParams.get('course_id') || '';
  const initialLessonId = searchParams.get('lesson_id') || '';
  const rawScopeParam = searchParams.get('scope');
  const bankScope: BankScope = lockedScope || (rawScopeParam === 'EXAM_BANK' ? 'EXAM_BANK' : 'TEACHING_BANK');
  const setBankScope = (nextScope: BankScope) => {
    if (lockedScope) return;
    const next = new URLSearchParams(searchParams);
    if (nextScope === 'TEACHING_BANK') next.delete('scope');
    else next.set('scope', nextScope);
    setSearchParams(next, { replace: true });
  };
  const rawTabParam = searchParams.get('tab');
  const activeTabFromUrl: 'questions' | 'assignments' | 'exam_templates' | 'resources' =
    rawTabParam === 'assignments' || rawTabParam === 'exam_templates' || rawTabParam === 'resources'
      ? rawTabParam
      : 'questions';
  const examTabFromUrl: 'questions' | 'blueprints' | 'paper_sets' | 'assignments' =
    rawTabParam === 'blueprints' ||
    rawTabParam === 'paper_sets' ||
    rawTabParam === 'assignments'
      ? rawTabParam
      : 'questions';
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });

  const meRes = useAsync(() => teachingApi.me(), []);
  const needTeachingTree = !lockedScope || lockedScope === 'TEACHING_BANK';
  const needExamTree = !lockedScope || lockedScope === 'EXAM_BANK';
  const teachingTreeRes = useAsync(
    () => (needTeachingTree ? masterApi.getBanksTree(embeddedCourseId || undefined, 'TEACHING_BANK') : Promise.resolve(null)),
    [embeddedCourseId, needTeachingTree]
  );
  const examTreeRes = useAsync(
    () => (needExamTree ? masterApi.getBanksTree(embeddedCourseId || undefined, 'EXAM_BANK') : Promise.resolve(null)),
    [embeddedCourseId, needExamTree]
  );
  const treeRes = bankScope === 'EXAM_BANK' ? examTreeRes : teachingTreeRes;
  const [teachingExamReloadNonce, setTeachingExamReloadNonce] = useState(0);
  const [selected, setSelected] = useState<SelectedNode>({ level: 'ALL' });
  const bankTab = activeTabFromUrl;
  const setBankTab = (
    nextTab:
      | 'questions'
      | 'assignments'
      | 'exam_templates'
      | 'resources'
      | 'blueprints'
      | 'paper_sets'
  ) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'questions') next.delete('tab');
    else next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };
  const [workflowAssetId, setWorkflowAssetId] = useState<string | null>(null);
  const [workflowConfigOpen, setWorkflowConfigOpen] = useState(false);
  const [examReloadNonce, setExamReloadNonce] = useState(0);
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [difficultyFilter, setDifficultyFilter] = useState<QuestionDifficulty | ''>('');
  const [questionTypeFilter, setQuestionTypeFilter] = useState<QuestionType | ''>('');
  const [calibrationFilter, setCalibrationFilter] = useState<'all' | 'calibrated' | 'uncalibrated'>('all');
  const [workflowFilter, setWorkflowFilter] = useState<AssetWorkflowStatus | ''>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);
  const [drawerQuestion, setDrawerQuestion] = useState<BankQuestionRow | null>(null);
  const [detailAssignment, setDetailAssignment] = useState<AssignmentBankItem | null>(null);
  const [detailReturnAction, setDetailReturnAction] = useState<(() => void) | null>(null);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [duplicateDefaultPrompt, setDuplicateDefaultPrompt] = useState('');

  const [createQuestionOpen, setCreateQuestionOpen] = useState(false);
  const [createQuestionScope, setCreateQuestionScope] = useState<BankScope | null>(null);
  const [editingQuestion, setEditingQuestion] = useState<BankQuestionRow | null>(null);
  const [importQuestionOpen, setImportQuestionOpen] = useState(false);
  const [createAssignmentOpen, setCreateAssignmentOpen] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<AssignmentBankItem | null>(null);
  const [createResourceOpen, setCreateResourceOpen] = useState(false);
  const [editingResource, setEditingResource] = useState<BankResourceItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ title: string; message: string; onConfirm: () => Promise<void> } | null>(null);

  // Tự động chọn node từ query param khi tải cây xong
  useEffect(() => {
    const courses = treeRes.data?.courses;
    if (!courses || selected.level !== 'ALL') return;
    if (initialLessonId) {
      for (const crs of courses) {
        for (const tp of crs.topics) {
          for (const ch of tp.chapters) {
            const found = ch.lessons.find((l) => l.id === initialLessonId);
            if (found) {
              setSelected({
                level: 'LESSON',
                courseId: crs.id,
                topicId: tp.id,
                chapterId: ch.id,
                lessonId: found.id,
                title: found.title,
                canEdit: crs.can_edit,
              });
              return;
            }
          }
        }
      }
    } else if (initialCourseId) {
      const crs = courses.find((c) => c.id === initialCourseId);
      if (crs) setSelected({ level: 'COURSE', courseId: crs.id, title: crs.title, canEdit: crs.can_edit });
    }
  }, [treeRes.data, initialCourseId, initialLessonId, selected.level]);

  const filterParams = useMemo(() => {
    const base: Record<string, string | number | undefined> = { q: dq, page, page_size: pageSize };
    if (bankTab === 'questions') {
      if (difficultyFilter) base.difficulty = difficultyFilter;
      if (questionTypeFilter) base.question_type = questionTypeFilter;
      if (calibrationFilter !== 'all') base.calibration_status = calibrationFilter;
    }
    if (workflowFilter) base.workflow_status = workflowFilter;
    if (selected.level === 'ALL' && embeddedCourseId) base.course_id = embeddedCourseId;
    if (selected.level === 'COURSE') base.course_id = selected.courseId;
    if (selected.level === 'TOPIC') { base.course_id = selected.courseId; base.topic_id = selected.topicId; }
    if (selected.level === 'CHAPTER') { base.course_id = selected.courseId; base.chapter_id = selected.chapterId; }
    if (selected.level === 'LESSON') { base.course_id = selected.courseId; base.lesson_id = selected.lessonId; }
    return base;
  }, [selected, embeddedCourseId, dq, page, pageSize, bankTab, difficultyFilter, questionTypeFilter, calibrationFilter, workflowFilter]);

  const questionsRes = useAsync(
    () => (bankScope === 'TEACHING_BANK' && bankTab === 'questions' ? masterApi.listQuestionBank(filterParams) : Promise.resolve(null)),
    [bankScope, bankTab, filterParams]
  );
  const assignmentsRes = useAsync(
    () => (bankScope === 'TEACHING_BANK' && bankTab === 'assignments' ? masterApi.listAssignmentBank(filterParams) : Promise.resolve(null)),
    [bankScope, bankTab, filterParams]
  );
  const resourcesRes = useAsync(
    () => (bankScope === 'TEACHING_BANK' && bankTab === 'resources' ? masterApi.listResourceBank(filterParams) : Promise.resolve(null)),
    [bankScope, bankTab, filterParams]
  );

  const courseOptions = useMemo<SimpleCourseOption[]>(
    () => (treeRes.data?.courses || []).map((c) => ({ id: c.id, code: c.code, title: c.title })),
    [treeRes.data]
  );
  const editableCourseIds = useMemo(
    () => new Set((treeRes.data?.courses || []).filter((c) => c.can_edit).map((c) => c.id)),
    [treeRes.data]
  );
  const canConfigureWorkflow = useMemo(
    () => Boolean(meRes.data?.user?.roles?.some((r) => ['ADMIN', 'SUPER_ADMIN', 'ACADEMIC_STAFF'].includes(r))),
    [meRes.data]
  );

  const lessonOptions = useMemo<LeafLessonOption[]>(() => {
    const out: LeafLessonOption[] = [];
    for (const crs of treeRes.data?.courses || []) {
      if (!crs.can_edit) continue;
      for (const tp of crs.topics) {
        for (const ch of tp.chapters) {
          for (const l of ch.lessons) {
            out.push({
              courseId: crs.id,
              courseCode: crs.code,
              courseTitle: crs.title,
              topicId: tp.id,
              topicTitle: tp.title,
              chapterId: ch.id,
              chapterTitle: ch.title,
              lessonId: l.id,
              lessonTitle: l.title,
            });
          }
        }
      }
    }
    return out;
  }, [treeRes.data]);

  const scopedLessonOptions = useMemo(() => {
    if (selected.level === 'LESSON') {
      const exact = lessonOptions.filter((o) => o.lessonId === selected.lessonId);
      return exact.length > 0 ? exact : lessonOptions;
    }
    if (selected.level === 'CHAPTER') {
      const sub = lessonOptions.filter((o) => o.chapterId === selected.chapterId);
      return sub.length > 0 ? sub : lessonOptions;
    }
    if (selected.level === 'TOPIC') {
      const sub = lessonOptions.filter((o) => o.topicId === selected.topicId);
      return sub.length > 0 ? sub : lessonOptions;
    }
    if (selected.level === 'COURSE') {
      const sub = lessonOptions.filter((o) => o.courseId === selected.courseId);
      return sub.length > 0 ? sub : lessonOptions;
    }
    return lessonOptions;
  }, [lessonOptions, selected]);

  const isLeafLesson = selected.level === 'LESSON';
  const canCreateAny = lessonOptions.length > 0;
  const defaultModalLessonId = isLeafLesson ? selected.lessonId : scopedLessonOptions[0]?.lessonId || '';

  const handleDownloadBankResource = async (id: string, fallbackName: string) => {
    try {
      const result = await teachingApi.downloadResource(id);
      if ('url' in result && result.url) {
        window.open(result.url, '_blank', 'noopener,noreferrer');
      } else if ('blob' in result) {
        saveBlob({ blob: result.blob, filename: result.filename || fallbackName || 'tai-nguyen' });
      }
    } catch (ex) {
      push('Không tải được tài liệu', errMsg(ex), 'error');
    }
  };

  const teachingVaultStats = useMemo(() => {
    const crs = teachingTreeRes.data?.courses || [];
    return {
      questions: crs.reduce((s, c) => s + (c.questions_count || 0), 0),
      assignments: crs.reduce((s, c) => s + (c.assignments_count || 0), 0),
      examTemplates: crs.reduce((s, c) => s + (c.exam_templates_count || 0), 0),
      resources: crs.reduce((s, c) => s + (c.resources_count || 0), 0),
    };
  }, [teachingTreeRes.data]);

  const examVaultStats = useMemo(() => {
    const crs = examTreeRes.data?.courses || [];
    return {
      questions: crs.reduce((s, c) => s + (c.questions_count || 0), 0),
      officialQuestions: crs.reduce((s, c) => s + (c.official_questions_count || 0), 0),
      blueprints: crs.reduce((s, c) => s + (c.blueprints_count || 0), 0),
      paperSets: crs.reduce((s, c) => s + (c.paper_sets_count || 0), 0),
    };
  }, [examTreeRes.data]);

  const reloadAll = () => {
    if (needTeachingTree) teachingTreeRes.reload();
    if (needExamTree) examTreeRes.reload();
    if (bankScope === 'EXAM_BANK') {
      setExamReloadNonce((n) => n + 1);
      return;
    }
    if (bankTab === 'questions') questionsRes.reload();
    if (bankTab === 'assignments') assignmentsRes.reload();
    if (bankTab === 'exam_templates') setTeachingExamReloadNonce((n) => n + 1);
    if (bankTab === 'resources') resourcesRes.reload();
  };

  const selectedCourseIdForModals =
    selected.level !== 'ALL' ? (selected as { courseId?: string }).courseId || embeddedCourseId || '' : embeddedCourseId || '';

  return (
    <div className={embeddedCourseId ? 't-embedded-banks' : 't-page'}>
      {!embeddedCourseId && (
        <div className="em-header-bar">
          <div className="em-header-title">
            <div>
              <h1>{bankScope === 'EXAM_BANK' ? 'Kho Đề thi' : 'Ngân hàng Học liệu'}</h1>
            </div>
          </div>
          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            <Btn variant="quiet" onClick={() => setWorkflowConfigOpen(true)}>
              Cấu hình Quy trình
            </Btn>
            {bankScope === 'EXAM_BANK' && (
              <Btn
                variant="secondary"
                onClick={() => {
                  setCreateQuestionScope('EXAM_BANK');
                  setCreateQuestionOpen(true);
                }}
                icon={<IconPlus size={16} />}
              >
                Tạo câu hỏi Đề thi
              </Btn>
            )}
          </div>
        </div>
      )}

      {/* Bộ chọn 2 Kho độc lập chỉ hiện nếu không khóa phạm vi (fallback tương thích ngược) */}
      {!lockedScope && (
        <div className="em-vault-grid" role="tablist" aria-label="Chọn giữa Kho Giảng dạy và Kho Khảo thí">
        <button
          type="button"
          role="tab"
          aria-selected={bankScope === 'TEACHING_BANK'}
          data-vault="TEACHING_BANK"
          className={`em-vault-card ${bankScope === 'TEACHING_BANK' ? 'is-active' : ''}`}
          onClick={() => {
            setBankScope('TEACHING_BANK');
            setPage(1);
          }}
        >
          <div className="em-vault-card__head">
            <div className="em-vault-card__title-group">
              <span className="em-vault-icon em-vault-icon--teaching" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                  <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
                </svg>
              </span>
              <div>
                <div className="em-vault-card__title">1. Kho Giảng dạy (Học liệu &amp; Luyện tập)</div>
                <div className="em-vault-card__rule">Nháp → Gắn vào bài học đang soạn → Chính thức khi ban hành môn học</div>
              </div>
            </div>
            <span className={`em-vault-badge ${bankScope === 'TEACHING_BANK' ? 'is-active' : ''}`}>
              {bankScope === 'TEACHING_BANK' ? 'Đang chọn' : 'Chuyển sang'}
            </span>
          </div>
          <div className="em-vault-card__metrics tabular-nums">
            <span><strong>{teachingVaultStats.questions}</strong> câu luyện tập</span>
            <span>·</span>
            <span><strong>{teachingVaultStats.assignments}</strong> bài tập mẫu</span>
            <span>·</span>
            <span><strong>{teachingVaultStats.examTemplates}</strong> bài kiểm tra</span>
            <span>·</span>
            <span><strong>{teachingVaultStats.resources}</strong> tài liệu bài giảng</span>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={bankScope === 'EXAM_BANK'}
          data-vault="EXAM_BANK"
          className={`em-vault-card ${bankScope === 'EXAM_BANK' ? 'is-active' : ''}`}
          onClick={() => {
            setBankScope('EXAM_BANK');
            setPage(1);
          }}
        >
          <div className="em-vault-card__head">
            <div className="em-vault-card__title-group">
              <span className="em-vault-icon em-vault-icon--exam" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <rect x="4" y="4" width="16" height="16" rx="2" />
                  <path d="M9 9h6M9 13h6M9 17h4" />
                </svg>
              </span>
              <div>
                <div className="em-vault-card__title">2. Kho Khảo thí (Câu hỏi thi, Ma trận &amp; Mã đề)</div>
                <div className="em-vault-card__rule">Nháp → Duyệt Khoa → Duyệt Khảo thí → Chính thức mới được sinh đề &amp; mở{'\u00A0'}thi</div>
              </div>
            </div>
            <span className={`em-vault-badge ${bankScope === 'EXAM_BANK' ? 'is-active' : ''}`}>
              {bankScope === 'EXAM_BANK' ? 'Đang chọn' : 'Chuyển sang'}
            </span>
          </div>
          <div className="em-vault-card__metrics tabular-nums">
            <span><strong>{examVaultStats.questions}</strong> câu thi ({examVaultStats.officialQuestions} chính thức)</span>
            <span>·</span>
            <span><strong>{examVaultStats.blueprints}</strong> ma trận đề</span>
            <span>·</span>
            <span><strong>{examVaultStats.paperSets}</strong> bộ đề thi</span>
          </div>
        </button>
        </div>
      )}

      {bankScope === 'EXAM_BANK' ? (
        <ExamBankWorkspace
          courses={courseOptions}
          treeCourses={treeRes.data?.courses || []}
          treeLoading={treeRes.loading}
          treeError={treeRes.error}
          onRetryTree={treeRes.reload}
          selectedNode={selected}
          onSelectNode={(n) => setSelected(n)}
          hideCourseHeader={Boolean(embeddedCourseId)}
          editableCourseIds={editableCourseIds}
          activeTab={examTabFromUrl}
          onTabChange={(next) => {
            setBankTab(next);
            setPage(1);
          }}
          reloadNonce={examReloadNonce}
          onReload={reloadAll}
          onOpenWorkflow={(assetId, onReturn) => {
            setDetailReturnAction(onReturn ? () => onReturn : null);
            setWorkflowAssetId(assetId);
          }}
          onOpenImport={() => setImportQuestionOpen(true)}
          onOpenScanDuplicates={(promptText, _cid, onReturn) => {
            setDuplicateDefaultPrompt(promptText || '');
            setDetailReturnAction(onReturn ? () => onReturn : null);
            setDuplicateOpen(true);
          }}
          onOpenCreateQuestion={() => {
            setCreateQuestionScope('EXAM_BANK');
            setCreateQuestionOpen(true);
          }}
          onOpenEditQuestion={(item) => setEditingQuestion(item)}
        />
      ) : (
        <div className="em-bank-shell">
          <BankFolderTreeSidebar
            className="em-tree-desktop"
            bankScope="TEACHING_BANK"
            activeTab={bankTab}
            courses={treeRes.data?.courses || []}
            loading={treeRes.loading}
            error={treeRes.error}
            onRetry={treeRes.reload}
            hideCourseHeader={Boolean(embeddedCourseId)}
            selected={selected}
            onSelect={(node) => {
              setSelected(node);
              setPage(1);
            }}
          />

          <div className="em-bank-main">
            <Tabs
              active={bankTab}
              onChange={(t) => { setBankTab(t as typeof bankTab); setPage(1); }}
              tabs={[
                { id: 'questions', label: 'Ngân hàng câu hỏi' },
                { id: 'assignments', label: 'Ngân hàng bài tập' },
                { id: 'exam_templates', label: 'Ngân hàng bài kiểm tra' },
                { id: 'resources', label: 'Ngân hàng tài liệu' },
              ]}
            />

            {bankTab === 'questions' ? (
              <QuestionBankEduMatePanel
                bankScope="TEACHING_BANK"
                treeCourses={treeRes.data?.courses || []}
                selectedNode={selected}
                editableCourseIds={editableCourseIds}
                items={questionsRes.data?.items || []}
                total={questionsRes.data?.total || 0}
                page={page}
                pageSize={questionsRes.data?.page_size || 20}
                loading={questionsRes.loading}
                error={questionsRes.error}
                stats={questionsRes.data?.stats}
                search={q}
                onSearchChange={setQ}
                workflowFilter={workflowFilter}
                onWorkflowFilterChange={setWorkflowFilter}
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
                onRetry={questionsRes.reload}
                onReloadAll={reloadAll}
                onOpenMobileTree={() => setMobileTreeOpen(true)}
                onOpenDetailDrawer={(item) => setDrawerQuestion(item)}
                onOpenWorkflow={(assetId) => setWorkflowAssetId(assetId)}
                onOpenEdit={(item) => setEditingQuestion(item)}
                onDeleteQuestion={(item) =>
                  setConfirmDelete({
                    title: item.asset_code ? `Xóa câu hỏi "${item.asset_code}"?` : 'Xóa câu hỏi này?',
                    message: 'Câu hỏi sẽ bị xóa khỏi Ngân hàng Giảng dạy nếu chưa khóa quy trình.',
                    onConfirm: async () => {
                      try {
                        await masterApi.deleteQuestionBankItem(item.id);
                        setConfirmDelete(null);
                        push('Đã xóa câu hỏi', '', 'info');
                        reloadAll();
                      } catch (ex) {
                        push('Không xóa được câu hỏi', errMsg(ex), 'error');
                      }
                    },
                  })
                }
                onOpenCreate={() => {
                  setCreateQuestionScope('TEACHING_BANK');
                  setCreateQuestionOpen(true);
                }}
                onOpenImport={() => setImportQuestionOpen(true)}
                canCreate={treeRes.loading && !treeRes.data ? true : canCreateAny}
              />
            ) : bankTab === 'exam_templates' ? (
              <ExamTemplateBankPanel
                courses={treeRes.data?.courses || []}
                lessonOptions={lessonOptions}
                scopedLessonOptions={scopedLessonOptions}
                defaultLessonId={defaultModalLessonId}
                selectedNode={selected}
                onOpenMobileTree={() => setMobileTreeOpen(true)}
                onOpenWorkflow={(assetId) => setWorkflowAssetId(assetId)}
                reloadNonce={teachingExamReloadNonce}
                onChanged={reloadAll}
              />
            ) : (
              <div className="em-qb-main-card">
                <div className="em-qb-header">
                  <div className="em-qb-header__title-wrap">
                    <Btn small variant="secondary" className="em-mobile-tree-btn" onClick={() => setMobileTreeOpen(true)}>
                      Đề cương ({selected.level === 'ALL' ? 'Tất cả' : selected.title})
                    </Btn>
                    <div style={{ minWidth: 0 }}>
                      <h2 className="em-qb-heading">
                        {selected.level === 'ALL'
                          ? bankTab === 'assignments'
                            ? 'Tất cả bài tập Kho Giảng dạy'
                            : 'Tất cả tài liệu Kho Giảng dạy'
                          : selected.level === 'COURSE'
                            ? bankTab === 'assignments'
                              ? `Tất cả bài tập môn ${selected.title}`
                              : `Tất cả tài liệu môn ${selected.title}`
                            : selected.title}
                      </h2>
                      <p className="em-qb-subheading tabular-nums">
                        {bankTab === 'assignments'
                          ? assignmentsRes.loading && !assignmentsRes.data
                            ? 'Đang tải…'
                            : `Tổng ${assignmentsRes.data?.total ?? 0} bài tập`
                          : resourcesRes.loading && !resourcesRes.data
                            ? 'Đang tải…'
                            : `Tổng ${resourcesRes.data?.total ?? 0} tài liệu`}
                      </p>
                    </div>
                  </div>

                  <div className="em-qb-toolbar-actions">
                    {bankTab === 'assignments' && (
                      <Btn small variant="primary" disabled={!canCreateAny} onClick={() => setCreateAssignmentOpen(true)} icon={<IconPlus size={14} />}>Thêm bài tập</Btn>
                    )}
                    {bankTab === 'resources' && (
                      <Btn small variant="primary" disabled={!canCreateAny} onClick={() => setCreateResourceOpen(true)} icon={<IconPlus size={14} />}>Đẩy / Thêm tài liệu</Btn>
                    )}
                  </div>
                </div>

                {!treeRes.loading && !canCreateAny && (
                  <div className="m-semantic-notice" data-tone="warning">
                    Chưa có bài học nào trong các môn học bạn phụ trách. Hãy tạo ít nhất 1 Chương và 1 Bài học trong <strong>Môn học &amp; Giáo trình</strong> để gắn học liệu.
                  </div>
                )}

                <div className="t-toolbar" style={{ justifyContent: 'space-between' }}>
                  <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                    <SearchInput
                      value={q}
                      onChange={(v) => { setQ(v); setPage(1); }}
                      placeholder={
                        bankTab === 'assignments'
                          ? 'Tìm tên bài tập, mô tả…'
                          : 'Tìm tên tài liệu, thẻ…'
                      }
                      label="Tìm kiếm học liệu"
                    />
                  </div>
                  <SearchableSelect
                    searchable={false}
                    ariaLabel="Lọc theo trạng thái quy trình"
                    value={workflowFilter}
                    onChange={(v) => { setWorkflowFilter(v as AssetWorkflowStatus | ''); setPage(1); }}
                    options={[
                      { value: '', label: 'Tất cả trạng thái' },
                      { value: 'OFFICIAL', label: 'Chính thức' },
                      { value: 'APPROVED', label: 'Đã duyệt' },
                      { value: 'REVIEW', label: 'Chờ thẩm định' },
                      { value: 'DRAFT', label: 'Bản nháp' },
                    ]}
                  />
                </div>

            {bankTab === 'assignments' && (
              <>
                {assignmentsRes.loading && !assignmentsRes.data && <Loading rows={4} />}
                {assignmentsRes.error && <ErrorState error={assignmentsRes.error} onRetry={assignmentsRes.reload} />}
                {!assignmentsRes.loading && assignmentsRes.data && assignmentsRes.data.items.length === 0 && (
                  <EmptyState title="Chưa có bài tập mẫu nào ở nút này" />
                )}
                {assignmentsRes.data && assignmentsRes.data.items.length > 0 && (
                  <>
                    <div className={`t-table-card t-table-wrap${assignmentsRes.loading ? ' em-refreshing' : ''}`}>
                      <table className="t-table em-assign-table">
                        <thead>
                          <tr>
                            <th>Tên bài tập</th>
                            <th className="t-num-col">Điểm</th>
                            <th className="t-num-col">Số câu</th>
                            <th className="center">Bắt buộc</th>
                            <th>Trạng thái</th>
                            <th className="t-actions-col">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {assignmentsRes.data.items.map((a) => (
                            <tr
                              key={a.id}
                              className="em-clickable-row"
                              onClick={(e) => {
                                if ((e.target as HTMLElement).closest('button, a, input')) return;
                                setDetailAssignment(a);
                              }}
                            >
                              <td style={{ fontSize: 13 }}>{a.title}</td>
                              <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>{fmtScore(a.max_score)}</td>
                              <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>{getAssignmentQuestionCount(a)}</td>
                              <td className="center" style={{ fontSize: 13 }}>
                                <MandatoryMark value={a.is_mandatory !== false} />
                              </td>
                              <td>
                                <Badge kind="assetWorkflow" value={a.workflow_status || 'OFFICIAL'} />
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
                                      onClick={() => setWorkflowAssetId(a.asset_id!)}
                                      aria-label={`Quy trình & phiên bản: ${a.title}`}
                                      title="Quy trình duyệt & phiên bản"
                                    >
                                      <IconHistory size={15} />
                                    </button>
                                  )}
                                  {editableCourseIds.has(a.course_id) && (
                                    <>
                                      <button
                                        type="button"
                                        className="t-icon-action"
                                        onClick={() => setEditingAssignment(a)}
                                        aria-label={`Chỉnh sửa bài tập ${a.title}`}
                                        title="Chỉnh sửa bài tập mẫu"
                                      >
                                        <IconEdit size={15} />
                                      </button>
                                      <button
                                        type="button"
                                        className="t-icon-action t-icon-action--danger"
                                        onClick={() =>
                                          setConfirmDelete({
                                            title: `Xóa bài tập mẫu "${a.title}"?`,
                                            message: 'Bài tập mẫu sẽ bị xóa khỏi ngân hàng môn học.',
                                            onConfirm: async () => {
                                              try {
                                                await masterApi.deleteAssignmentBankItem(a.id);
                                                setConfirmDelete(null);
                                                push('Đã xóa bài tập mẫu', '', 'info');
                                                reloadAll();
                                              } catch (ex) {
                                                push('Không xóa được bài tập mẫu', errMsg(ex), 'error');
                                              }
                                            },
                                          })
                                        }
                                        aria-label={`Xóa bài tập ${a.title}`}
                                        title="Xóa bài tập mẫu"
                                      >
                                        <IconTrash size={15} />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <Pagination
                        page={page}
                        pageSize={assignmentsRes.data.page_size}
                        total={assignmentsRes.data.total}
                        itemLabel="bài tập"
                        alwaysShow
                        onChange={setPage}
                        onPageSizeChange={(nextSize) => {
                          setPageSize(nextSize);
                          setPage(1);
                        }}
                      />
                    </div>
                  </>
                )}
              </>
            )}

            {bankTab === 'resources' && (
              <>
                {resourcesRes.loading && !resourcesRes.data && <Loading rows={4} />}
                {resourcesRes.error && <ErrorState error={resourcesRes.error} onRetry={resourcesRes.reload} />}
                {!resourcesRes.loading && resourcesRes.data && resourcesRes.data.items.length === 0 && (
                  <EmptyState title="Chưa có tài liệu nào ở nút này" />
                )}
                {resourcesRes.data && resourcesRes.data.items.length > 0 && (
                  <>
                    <div className={`t-table-card t-table-wrap${resourcesRes.loading ? ' em-refreshing' : ''}`}>
                      <table className="t-table">
                        <thead>
                          <tr>
                            <th>Tài liệu</th>
                            <th>Quy trình</th>
                            <th>Loại &amp; Liên kết</th>
                            <th className="actions">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {resourcesRes.data.items.map((r) => (
                            <tr key={r.id}>
                              <td style={{ minWidth: 160, fontSize: 13 }}>
                                <strong style={{ fontSize: 13 }}>{r.title}</strong>
                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                                  <Badge kind="resourceUsage" value={r.usage_type || 'MANDATORY'} />
                                  {(r.tags || []).map((tg) => (
                                    <CodeChip key={tg}><span style={{ fontSize: 12 }}>{tg}</span></CodeChip>
                                  ))}
                                </div>
                                {r.description && <div className="t-muted" style={{ fontSize: 11, marginTop: 2 }}>{r.description}</div>}
                              </td>
                              <td style={{ fontSize: 13 }}>
                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                                  <Badge kind="assetWorkflow" value={r.workflow_status || 'OFFICIAL'} />
                                  <CodeChip><span style={{ fontSize: 12 }}>{`v${r.current_version || 1}`}</span></CodeChip>
                                  {Boolean(r.links_count && r.links_count > 1) && (
                                    <CodeChip><span style={{ fontSize: 12 }}>{`${r.links_count} bài`}</span></CodeChip>
                                  )}
                                </div>
                              </td>
                              <td style={{ fontSize: 13 }}>
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                                  <CodeChip><span style={{ fontSize: 12 }}>{({ VIDEO: 'Video', DOCUMENT: 'Tài liệu', SLIDE: 'Slide bài giảng', LINK: 'Liên kết', AUDIO: 'Âm thanh', IMAGE: 'Hình ảnh' } as Record<string, string>)[r.resource_type] ?? r.resource_type}</span></CodeChip>
                                  {r.url ? (
                                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="t-row-link t-nowrap" style={{ fontSize: 11 }}>Mở liên kết</a>
                                  ) : (
                                    <button
                                      type="button"
                                      className="t-link-inline"
                                      title={r.file_name || r.title}
                                      style={{ maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 11 }}
                                      onClick={() => handleDownloadBankResource(r.id, r.file_name || r.title)}
                                    >
                                      <IconDownload size={14} />
                                      <span>Tải về{r.file_size_bytes ? ` (${fmtBytes(r.file_size_bytes)})` : ''}</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="t-actions-col">
                                <div className="t-course-row-actions">
                                  {r.url ? (
                                    <a
                                      href={r.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="t-icon-action"
                                      aria-label={`Xem tài liệu ${r.title}`}
                                      title="Mở xem tài liệu"
                                    >
                                      <IconEye size={15} />
                                    </a>
                                  ) : r.asset_id ? (
                                    <button
                                      type="button"
                                      className="t-icon-action"
                                      onClick={() => setWorkflowAssetId(r.asset_id!)}
                                      aria-label={`Xem chi tiết tài liệu ${r.title}`}
                                      title="Xem chi tiết tài liệu"
                                    >
                                      <IconEye size={15} />
                                    </button>
                                  ) : null}
                                  {r.asset_id && (
                                    <button
                                      type="button"
                                      className="t-icon-action"
                                      onClick={() => setWorkflowAssetId(r.asset_id!)}
                                      aria-label={`Quy trình & phiên bản: ${r.title}`}
                                      title="Quy trình duyệt & phiên bản"
                                    >
                                      <IconHistory size={15} />
                                    </button>
                                  )}
                                  {editableCourseIds.has(r.course_id) && (
                                    <>
                                      <button
                                        type="button"
                                        className="t-icon-action"
                                        onClick={() => setEditingResource(r)}
                                        aria-label={`Chỉnh sửa tài liệu ${r.title}`}
                                        title="Chỉnh sửa tài liệu"
                                      >
                                        <IconEdit size={15} />
                                      </button>
                                      <button
                                        type="button"
                                        className="t-icon-action t-icon-action--danger"
                                        onClick={() =>
                                          setConfirmDelete({
                                            title: `Xóa tài liệu "${r.title}"?`,
                                            message: 'Tài liệu sẽ bị gỡ khỏi danh mục ngân hàng học liệu.',
                                            onConfirm: async () => {
                                              try {
                                                await masterApi.deleteResourceBankItem(r.id);
                                                setConfirmDelete(null);
                                                push('Đã xóa tài liệu', '', 'info');
                                                reloadAll();
                                              } catch (ex) {
                                                push('Không xóa được tài liệu', errMsg(ex), 'error');
                                              }
                                            },
                                          })
                                        }
                                        aria-label={`Xóa tài liệu ${r.title}`}
                                        title="Xóa tài liệu"
                                      >
                                        <IconTrash size={15} />
                                      </button>
                                    </>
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
                      pageSize={resourcesRes.data.page_size}
                      total={resourcesRes.data.total}
                      itemLabel="tài liệu"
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
        </div>
      )}

      {(createQuestionOpen || editingQuestion) && (
        <QuestionDesignerModal
          bankScope={editingQuestion?.bank_scope || createQuestionScope || bankScope}
          courses={courseOptions}
          treeCourses={treeRes.data?.courses || []}
          lessonOptions={lessonOptions}
          defaultCourseId={editingQuestion?.course_id || selectedCourseIdForModals}
          defaultTopicId={editingQuestion?.topic_id || (selected.level === 'TOPIC' || selected.level === 'CHAPTER' || selected.level === 'LESSON' ? selected.topicId || '' : '')}
          defaultChapterId={editingQuestion?.chapter_id || (selected.level === 'CHAPTER' || selected.level === 'LESSON' ? selected.chapterId || '' : '')}
          defaultLessonId={editingQuestion?.lesson_id || defaultModalLessonId}
          existing={editingQuestion}
          onClose={() => {
            setCreateQuestionOpen(false);
            setCreateQuestionScope(null);
            setEditingQuestion(null);
          }}
          onSaved={(_saved, wasEdit) => {
            setCreateQuestionOpen(false);
            setCreateQuestionScope(null);
            setEditingQuestion(null);
            push(wasEdit ? 'Đã cập nhật câu hỏi' : 'Đã thêm câu hỏi vào ngân hàng', '', 'success');
            reloadAll();
          }}
        />
      )}

      <QuickImportQuestionsModal
        open={importQuestionOpen}
        bankScope={bankScope}
        courses={treeRes.data?.courses || []}
        lessonOptions={scopedLessonOptions}
        defaultCourseId={selectedCourseIdForModals || courseOptions[0]?.id || ''}
        defaultTopicId={selected.level === 'TOPIC' || selected.level === 'CHAPTER' || selected.level === 'LESSON' ? selected.topicId || '' : ''}
        defaultChapterId={selected.level === 'CHAPTER' || selected.level === 'LESSON' ? selected.chapterId || '' : ''}
        defaultLessonId={defaultModalLessonId}
        onClose={() => setImportQuestionOpen(false)}
        onImported={(cnt) => {
          setImportQuestionOpen(false);
          push(`Đã import ${cnt} câu hỏi vào ${bankScope === 'EXAM_BANK' ? 'Kho Đề thi' : 'Kho Giảng dạy'} (Bản nháp)`, '', 'success');
          reloadAll();
        }}
      />

      <DuplicateScannerModal
        open={duplicateOpen}
        courses={courseOptions}
        defaultCourseId={selectedCourseIdForModals}
        defaultBankScope={bankScope}
        defaultPrompt={duplicateDefaultPrompt}
        onClose={() => {
          setDuplicateOpen(false);
          setDetailReturnAction(null);
        }}
        onBack={
          detailReturnAction
            ? () => {
                const back = detailReturnAction;
                setDuplicateOpen(false);
                setDetailReturnAction(null);
                back();
              }
            : undefined
        }
        onDeleted={reloadAll}
      />

      <QuestionDetailDrawer
        question={
          drawerQuestion
            ? questionsRes.data?.items.find((x) => x.id === drawerQuestion.id) || drawerQuestion
            : null
        }
        canEdit={Boolean(drawerQuestion?.course_id && editableCourseIds.has(drawerQuestion.course_id))}
        onClose={() => setDrawerQuestion(null)}
        onOpenWorkflow={(assetId) => {
          const prevQ = drawerQuestion;
          setDrawerQuestion(null);
          setDetailReturnAction(prevQ ? () => () => setDrawerQuestion(prevQ) : null);
          setWorkflowAssetId(assetId);
        }}
        onEdit={(qRow) => {
          setDrawerQuestion(null);
          setEditingQuestion(qRow);
        }}
        onDelete={(qRow) => {
          setDrawerQuestion(null);
          setConfirmDelete({
            title: qRow.asset_code ? `Xóa câu hỏi "${qRow.asset_code}"?` : 'Xóa câu hỏi này?',
            message: 'Câu hỏi sẽ bị xóa khỏi Ngân hàng Giảng dạy nếu chưa khóa quy trình.',
            onConfirm: async () => {
              try {
                await masterApi.deleteQuestionBankItem(qRow.id);
                setConfirmDelete(null);
                push('Đã xóa câu hỏi', '', 'info');
                reloadAll();
              } catch (ex) {
                push('Không xóa được câu hỏi', errMsg(ex), 'error');
              }
            },
          });
        }}
        onScanDuplicates={(promptText) => {
          const prevQ = drawerQuestion;
          setDrawerQuestion(null);
          setDuplicateDefaultPrompt(promptText);
          setDetailReturnAction(prevQ ? () => () => setDrawerQuestion(prevQ) : null);
          setDuplicateOpen(true);
        }}
      />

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
          setDetailReturnAction(prevA ? () => () => setDetailAssignment(prevA) : null);
          setWorkflowAssetId(assetId);
        }}
        onEdit={(item) => {
          setDetailAssignment(null);
          setEditingAssignment(item);
        }}
        onDelete={(item) => {
          setDetailAssignment(null);
          setConfirmDelete({
            title: `Xóa bài tập mẫu "${item.title}"?`,
            message: 'Bài tập mẫu sẽ bị xóa khỏi ngân hàng môn học.',
            onConfirm: async () => {
              try {
                await masterApi.deleteAssignmentBankItem(item.id);
                setConfirmDelete(null);
                push('Đã xóa bài tập mẫu', '', 'info');
                reloadAll();
              } catch (ex) {
                push('Không xóa được bài tập mẫu', errMsg(ex), 'error');
              }
            },
          });
        }}
      />

      {mobileTreeOpen && (
        <Modal title="Chọn thư mục ngân hàng" onClose={() => setMobileTreeOpen(false)} width={440}>
          <BankFolderTreeSidebar
            bankScope={bankScope}
            courses={treeRes.data?.courses || []}
            loading={treeRes.loading}
            error={treeRes.error}
            onRetry={treeRes.reload}
            hideCourseHeader={Boolean(embeddedCourseId)}
            selected={selected}
            onSelect={(node) => {
              setSelected(node);
              setPage(1);
            }}
            onCloseMobile={() => setMobileTreeOpen(false)}
          />
        </Modal>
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

      {(createAssignmentOpen || editingAssignment) && canCreateAny && (
        <CreateBankAssignmentModal
          options={editingAssignment ? lessonOptions.filter((o) => o.courseId === editingAssignment.course_id) : scopedLessonOptions}
          defaultLessonId={editingAssignment?.lesson_id || defaultModalLessonId}
          existing={editingAssignment}
          onClose={() => { setCreateAssignmentOpen(false); setEditingAssignment(null); }}
          onSaved={() => {
            const wasEdit = Boolean(editingAssignment);
            setCreateAssignmentOpen(false);
            setEditingAssignment(null);
            push(wasEdit ? 'Đã cập nhật bài tập mẫu' : 'Đã thêm bài tập vào ngân hàng', '', 'success');
            reloadAll();
          }}
        />
      )}

      {(createResourceOpen || editingResource) && canCreateAny && (
        <CreateBankResourceModal
          options={editingResource ? lessonOptions.filter((o) => o.courseId === editingResource.course_id) : scopedLessonOptions}
          defaultLessonId={editingResource?.lesson_id || defaultModalLessonId}
          existing={editingResource}
          onClose={() => { setCreateResourceOpen(false); setEditingResource(null); }}
          onSaved={() => {
            const wasEdit = Boolean(editingResource);
            setCreateResourceOpen(false);
            setEditingResource(null);
            push(wasEdit ? 'Đã cập nhật tài liệu' : 'Đã lưu tài liệu vào ngân hàng', '', 'success');
            reloadAll();
          }}
        />
      )}

      {workflowAssetId && (
        <AssetDetailAndWorkflowModal
          assetId={workflowAssetId}
          onClose={() => {
            setWorkflowAssetId(null);
            setDetailReturnAction(null);
          }}
          onBack={
            detailReturnAction
              ? () => {
                  const back = detailReturnAction;
                  setWorkflowAssetId(null);
                  setDetailReturnAction(null);
                  back();
                }
              : undefined
          }
          onUpdated={reloadAll}
        />
      )}

      {workflowConfigOpen && (
        <WorkflowConfigModal
          canConfigure={canConfigureWorkflow}
          onClose={() => setWorkflowConfigOpen(false)}
          onSaved={reloadAll}
        />
      )}
    </div>
  );
};

const LessonTargetSelect: React.FC<{
  options: LeafLessonOption[];
  value: string;
  onChange: (lessonId: string) => void;
}> = ({ options, value, onChange }) => {
  const active = useMemo(
    () => options.find((o) => o.lessonId === value) || options[0] || null,
    [options, value]
  );

  const courses = useMemo(() => {
    const seen = new Map<string, string>();
    options.forEach((o) => {
      if (!seen.has(o.courseId)) seen.set(o.courseId, `${o.courseCode} — ${o.courseTitle}`);
    });
    return Array.from(seen.entries()).map(([courseId, label]) => ({ courseId, label }));
  }, [options]);

  const inCourse = useMemo(
    () => (active ? options.filter((o) => o.courseId === active.courseId) : []),
    [options, active]
  );

  const chapters = useMemo(() => {
    const topicCount = new Set(inCourse.map((o) => o.topicTitle)).size;
    const seen = new Map<string, string>();
    inCourse.forEach((o) => {
      const key = `${o.topicTitle}\0${o.chapterTitle}`;
      if (!seen.has(key)) {
        seen.set(key, topicCount > 1 ? `${o.topicTitle} › ${o.chapterTitle}` : o.chapterTitle);
      }
    });
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [inCourse]);

  const activeChapterKey = active ? `${active.topicTitle}\0${active.chapterTitle}` : '';
  const inChapter = useMemo(
    () => inCourse.filter((o) => `${o.topicTitle}\0${o.chapterTitle}` === activeChapterKey),
    [inCourse, activeChapterKey]
  );

  if (!active) {
    return (
      <Field label="Bài học gắn kết" required wide>
        <input className="t-input" value="Chưa có bài học nào trong giáo trình" disabled readOnly />
      </Field>
    );
  }

  return (
    <div className="t-field t-field--wide" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span className="t-field__label">
        Bài học gắn kết <span className="t-field__req">*</span>
      </span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="t-sub">Giáo trình</span>
          <UiSelect
            className="t-input"
            aria-label="Chọn giáo trình"
            value={active.courseId}
            onChange={(e) => {
              const next = options.find((o) => o.courseId === e.target.value);
              if (next) onChange(next.lessonId);
            }}
          >
            {courses.map((c) => (
              <option key={c.courseId} value={c.courseId}>{c.label}</option>
            ))}
          </UiSelect>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="t-sub">Chương</span>
          <UiSelect
            className="t-input"
            aria-label="Chọn chương"
            value={activeChapterKey}
            onChange={(e) => {
              const next = inCourse.find((o) => `${o.topicTitle}\0${o.chapterTitle}` === e.target.value);
              if (next) onChange(next.lessonId);
            }}
          >
            {chapters.map((ch) => (
              <option key={ch.key} value={ch.key}>{ch.label}</option>
            ))}
          </UiSelect>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="t-sub">Bài học</span>
          <UiSelect
            className="t-input"
            aria-label="Chọn bài học"
            value={active.lessonId}
            onChange={(e) => onChange(e.target.value)}
            required
          >
            {inChapter.map((ls) => (
              <option key={ls.lessonId} value={ls.lessonId}>{ls.lessonTitle}</option>
            ))}
          </UiSelect>
        </label>
      </div>
    </div>
  );
};

const CreateBankAssignmentModal: React.FC<{
  options: LeafLessonOption[];
  defaultLessonId: string;
  existing?: AssignmentBankItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ options, defaultLessonId, existing, onClose, onSaved }) => {
  const existingAttachments = useMemo<BankQuestionAttachment[]>(
    () => extractBankQuestionAttachments(existing?.attachments),
    [existing]
  );

  const [lessonId, setLessonId] = useState(existing?.lesson_id || defaultLessonId || options[0]?.lessonId || '');
  const picked = options.find((o) => o.lessonId === lessonId) || options[0];
  const [title, setTitle] = useState(existing?.title || '');
  const [instructions, setInstructions] = useState(existing?.instructions || '');
  const [submissionType, setSubmissionType] = useState<AssignmentSubmissionType>(existing?.submission_type || 'MIXED');
  const [maxScore, setMaxScore] = useState(Number(existing?.max_score ?? 10));
  const [dueAt, setDueAt] = useState(toDateTimeLocal(existing?.due_at));
  const [isMandatory, setIsMandatory] = useState(existing ? Boolean(existing.is_mandatory) : true);
  const [selectedQuestions, setSelectedQuestions] = useState<BankQuestionAttachment[]>(existingAttachments);
  const [questionTab, setQuestionTab] = useState<'bank' | 'essay'>('bank');
  const [essayPrompt, setEssayPrompt] = useState('');
  const [essayPoints, setEssayPoints] = useState('2');
  const [essaySampleAnswer, setEssaySampleAnswer] = useState('');
  const [questionNotice, setQuestionNotice] = useState<string | null>(null);
  const [outcomeIds, setOutcomeIds] = useState<string[]>(existing?.outcome_ids || []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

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

  const handleLessonChange = (nextLessonId: string) => {
    const nextOption = options.find((o) => o.lessonId === nextLessonId);
    if (nextOption && picked && nextOption.courseId !== picked.courseId) {
      setSelectedQuestions((prev) => prev.filter((q) => q.kind === 'INLINE_ESSAY'));
      setOutcomeIds([]);
    }
    setLessonId(nextLessonId);
  };

  const handleBankSelectionChange = (next: BankQuestionAttachment[]) => {
    setQuestionNotice(null);
    setSelectedQuestions(next);
  };

  const handleAddInlineEssay = () => {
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
    const newItem: BankQuestionAttachment = {
      kind: 'INLINE_ESSAY',
      bank_question_id: `inline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      prompt: promptText,
      question_type: 'SHORT_ANSWER',
      points: pts,
      options: [],
      ...(essaySampleAnswer.trim() ? { sample_answer: essaySampleAnswer.trim() } : {}),
    };
    setSelectedQuestions((prev) => [...prev, newItem]);
    setEssayPrompt('');
    setEssaySampleAnswer('');
    setQuestionNotice(null);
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
    setSelectedQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleDistributeNonEssayPoints = () => {
    setQuestionNotice(null);
    const nonEssayIndices = selectedQuestions
      .map((q, idx) => (q.question_type !== 'SHORT_ANSWER' ? idx : -1))
      .filter((idx) => idx >= 0);
    if (nonEssayIndices.length === 0) {
      setQuestionNotice('Chưa có câu hỏi không phải tự luận để chia đều điểm.');
      return;
    }
    const essaySum = round2(
      selectedQuestions
        .filter((q) => q.question_type === 'SHORT_ANSWER')
        .reduce((sum, q) => sum + (Number(q.points) || 0), 0)
    );
    const remaining = round2(targetMaxScore - essaySum);
    if (remaining <= 0) {
      setQuestionNotice(
        `Tổng điểm các câu tự luận (${essaySum} điểm) đã lớn hơn hoặc bằng Điểm tối đa (${targetMaxScore} điểm). Hãy giảm điểm tự luận hoặc tăng Điểm tối đa trước khi chia đều.`
      );
      return;
    }
    const totalCents = Math.round(remaining * 100);
    const count = nonEssayIndices.length;
    const baseCents = Math.floor(totalCents / count);
    const remainder = totalCents - baseCents * count;
    const distributedByIndex = new Map<number, number>();
    nonEssayIndices.forEach((qIdx, pos) => {
      const extra = pos >= count - remainder ? 1 : 0;
      distributedByIndex.set(qIdx, (baseCents + extra) / 100);
    });
    setSelectedQuestions((prev) =>
      prev.map((q, idx) => (distributedByIndex.has(idx) ? { ...q, points: distributedByIndex.get(idx)! } : q))
    );
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked) return;
    if (selectedQuestions.length > 0 && !pointsMatched) {
      setErr(
        `Tổng điểm các câu hỏi (${selectedPointsTotal} điểm) phải khớp với Điểm tối đa của bài tập (${targetMaxScore} điểm) mới có thể lưu bài.`
      );
      return;
    }
    const finalInstructions =
      instructions.trim() || (selectedQuestions.length > 0 ? 'Hoàn thành các câu hỏi trong bài tập.' : '');
    if (!finalInstructions) {
      setErr('Vui lòng nhập hướng dẫn hoặc thêm ít nhất 1 câu hỏi cho bài tập.');
      return;
    }
    setBusy(true);
    setErr(null);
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
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={existing ? 'Chỉnh sửa bài tập mẫu' : 'Thêm bài tập vào ngân hàng'}
      onClose={onClose}
      width={800}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn
            variant="primary"
            type="submit"
            form="ab-create-form"
            loading={busy}
            disabled={selectedQuestions.length > 0 && !pointsMatched}
            title={
              selectedQuestions.length > 0 && !pointsMatched
                ? `Tổng điểm câu hỏi (${selectedPointsTotal}đ) chưa bằng Điểm tối đa (${targetMaxScore}đ)`
                : undefined
            }
          >
            {existing ? 'Cập nhật bài tập' : 'Lưu bài tập'}
          </Btn>
        </>
      }
    >
      <form id="ab-create-form" className="t-form-grid" onSubmit={submit}>
        <LessonTargetSelect options={options} value={lessonId} onChange={handleLessonChange} />
        <Field label="Tên bài tập" required wide>
          <input
            className="t-input"
            placeholder="Nhập tên bài tập…"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </Field>
        <Field label="Hình thức nộp">
          <UiSelect className="t-input" value={submissionType} onChange={(e) => setSubmissionType(e.target.value as AssignmentSubmissionType)}>
            <option value="ONLINE_DIRECT">Làm trực tiếp trên phần mềm (Nộp &amp; xem kết quả ngay)</option>
            <option value="MIXED">Tổng hợp (Bài viết + Link/Tệp)</option>
            <option value="TEXT">Văn bản trực tuyến</option>
            <option value="LINK">Liên kết (Link)</option>
            <option value="FILE">Tệp đính kèm</option>
          </UiSelect>
        </Field>
        <Field label="Điểm tối đa">
          <input
            type="number"
            min={1}
            max={1000}
            step="0.5"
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
        <Field label="Tính chất bài tập">
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32, cursor: 'pointer' }}>
            <input type="checkbox" checked={isMandatory} onChange={(e) => setIsMandatory(e.target.checked)} />
            <span>Bài tập bắt buộc (điều kiện dự thi)</span>
          </label>
        </Field>

        {/* Phần câu hỏi: Tab lấy từ Ngân hàng hoặc Tạo trực tiếp câu tự luận + Chia đều điểm & Check tổng điểm */}
        <div className="t-field t-field--wide em-assign-qbuilder">
          <div className="em-assign-qbuilder__head">
            <div>
              <span className="t-field__label">Câu hỏi bài tập (tùy chọn)</span>
              <div className="t-sub tabular-nums">
                {selectedQuestions.length === 0 ? (
                  'Chọn câu hỏi từ Ngân hàng hoặc tạo trực tiếp câu tự luận'
                ) : (
                  <>
                    Đã chọn <strong>{selectedQuestions.length}</strong> câu · Tổng{' '}
                    <strong style={{ color: pointsMatched ? 'var(--status-success)' : 'var(--status-danger)' }}>
                      {selectedPointsTotal} / {targetMaxScore} điểm
                    </strong>{' '}
                    ({pointsMatched ? 'Khớp tổng điểm' : pointsDiff > 0 ? `Còn thiếu ${pointsDiff}đ` : `Vượt ${Math.abs(pointsDiff)}đ`})
                  </>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {nonEssayCount > 0 && (
                <Btn
                  type="button"
                  small
                  variant="secondary"
                  onClick={handleDistributeNonEssayPoints}
                  title="Chia đều tổng điểm còn lại cho các câu hỏi không phải tự luận"
                >
                  Chia đều điểm ({nonEssayCount} câu)
                </Btn>
              )}
              {selectedQuestions.length > 0 && (
                <Btn
                  type="button"
                  small
                  variant="ghost"
                  onClick={() => {
                    setSelectedQuestions([]);
                    setQuestionNotice(null);
                  }}
                >
                  Xóa hết ({selectedQuestions.length})
                </Btn>
              )}
            </div>
          </div>

          <SegmentedControl<'bank' | 'essay'>
            ariaLabel="Nguồn câu hỏi bài tập"
            value={questionTab}
            onChange={setQuestionTab}
            options={[
              { value: 'bank', label: 'Lấy từ Ngân hàng câu hỏi' },
              { value: 'essay', label: 'Tạo trực tiếp' },
            ]}
          />

          {questionTab === 'bank' ? (
            <BankQuestionPicker
              embedded
              courseId={picked?.courseId}
              lessonId={picked?.lessonId}
              selected={selectedQuestions}
              onChange={handleBankSelectionChange}
            />
          ) : (
            <div className="em-assign-qbuilder__essay">
              <LatexInputControl
                as="textarea"
                rows={2}
                placeholder="Nhập nội dung câu hỏi tự luận (hỗ trợ $...$ cho công thức LaTeX)…"
                value={essayPrompt}
                onChange={setEssayPrompt}
                ariaLabel="Nội dung câu hỏi tự luận"
              />
              <div className="em-assign-qbuilder__essay-row">
                <input
                  type="number"
                  min={0.25}
                  max={1000}
                  step="0.25"
                  className="t-input tabular-nums"
                  style={{ width: 120 }}
                  value={essayPoints}
                  onChange={(e) => setEssayPoints(e.target.value)}
                  placeholder="Điểm"
                  aria-label="Điểm câu tự luận"
                />
                <input
                  type="text"
                  className="t-input"
                  style={{ flex: '1 1 220px' }}
                  value={essaySampleAnswer}
                  onChange={(e) => setEssaySampleAnswer(e.target.value)}
                  placeholder="Gợi ý chấm / Đáp án mẫu (tùy chọn)…"
                  aria-label="Gợi ý chấm hoặc đáp án mẫu"
                />
                <Btn type="button" small variant="primary" onClick={handleAddInlineEssay} icon={<IconPlus size={14} />}>
                  Thêm câu
                </Btn>
              </div>
            </div>
          )}

          {questionNotice && (
            <div className="m-semantic-notice" data-tone="warning" style={{ padding: '8px 12px', fontSize: 12.5 }}>
              {questionNotice}
            </div>
          )}

          {selectedQuestions.length > 0 && (
            <div className="em-assign-qbuilder__selected">
              <div className="em-assign-qbuilder__selected-head">
                <span className="t-small" style={{ fontWeight: 700 }}>
                  Danh sách câu hỏi đã chọn ({selectedQuestions.length})
                </span>
                <span
                  className={`em-qbadge tabular-nums ${pointsMatched ? 'em-qbadge--diff' : 'em-qbadge--clo'}`}
                  data-level={pointsMatched ? 'EASY' : undefined}
                >
                  {selectedPointsTotal} / {targetMaxScore}
                </span>
              </div>
              <div className="em-assign-qbuilder__list">
                {selectedQuestions.map((qItem, idx) => (
                  <div key={`${qItem.bank_question_id}-${idx}`} className="em-assign-qbuilder__row">
                    <span className="em-assign-qbuilder__idx tabular-nums">Câu {idx + 1}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="em-assign-qbuilder__prompt">
                        <MathText text={qItem.prompt} />
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                        <span className="em-qbadge em-qbadge--type">
                          {qItem.kind === 'INLINE_ESSAY' ? 'Tự luận trực tiếp' : label('questionType', qItem.question_type)}
                        </span>
                        {qItem.sample_answer && (
                          <span className="t-small t-muted">Gợi ý: {qItem.sample_answer}</span>
                        )}
                      </div>
                    </div>
                    <div className="em-assign-qbuilder__pts-wrap">
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        step="0.25"
                        className="t-input em-assign-qbuilder__pts tabular-nums"
                        value={qItem.points}
                        onChange={(e) => handleUpdateQuestionPoints(idx, e.target.value)}
                        aria-label={`Điểm Câu ${idx + 1}`}
                      />
                      <span className="t-small t-muted">đ</span>
                    </div>
                    <button
                      type="button"
                      className="t-icon-action t-icon-action--danger"
                      onClick={() => handleRemoveQuestion(idx)}
                      aria-label={`Bỏ Câu ${idx + 1}`}
                      title="Bỏ câu hỏi này"
                    >
                      <IconTrash size={14} />
                    </button>
                  </div>
                ))}
              </div>
              {!pointsMatched && (
                <div className="m-semantic-notice" data-tone="warning" style={{ padding: '8px 12px', fontSize: 12.5 }}>
                  Tổng điểm các câu hỏi hiện tại (<strong>{selectedPointsTotal}đ</strong>) chưa khớp với Điểm tối đa (
                  <strong>{targetMaxScore}đ</strong>). Hãy nhấn <strong>Chia đều điểm</strong> hoặc điều chỉnh điểm từng câu trước khi lưu bài tập.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="t-field--wide" style={{ gridColumn: '1 / -1' }}>
          <OutcomeMultiSelectField
            courseId={picked?.courseId}
            selectedIds={outcomeIds}
            onChange={setOutcomeIds}
          />
        </div>
        <Field label="Hướng dẫn chi tiết cho học viên" required={selectedQuestions.length === 0} wide>
          <LatexInputControl
            as="textarea"
            rows={4}
            placeholder="Nhập yêu cầu và hướng dẫn làm bài cho học viên (hỗ trợ $...$ cho công thức LaTeX)…"
            value={instructions}
            onChange={setInstructions}
            required={selectedQuestions.length === 0}
            ariaLabel="Hướng dẫn chi tiết cho học viên"
          />
        </Field>
        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};

const readFileAsBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res.includes(',') ? res.split(',').pop() || '' : res);
    };
    reader.onerror = () => reject(new Error('Không đọc được tệp đã chọn.'));
    reader.readAsDataURL(file);
  });

const CreateBankResourceModal: React.FC<{
  options: LeafLessonOption[];
  defaultLessonId: string;
  existing?: BankResourceItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ options, defaultLessonId, existing, onClose, onSaved }) => {
  const isEditing = Boolean(existing);
  const isExternalExisting = Boolean(existing?.url);
  const [lessonId, setLessonId] = useState(existing?.lesson_id || defaultLessonId || options[0]?.lessonId || '');
  const picked = options.find((o) => o.lessonId === lessonId) || options[0];
  const [mode, setMode] = useState<'UPLOAD' | 'LINK'>(isExternalExisting ? 'LINK' : 'UPLOAD');
  const [title, setTitle] = useState(existing?.title || '');
  const [resourceType, setResourceType] = useState<'LINK' | 'VIDEO' | 'PDF' | 'FILE'>(
    (existing?.resource_type as 'LINK' | 'VIDEO' | 'PDF' | 'FILE') || 'PDF'
  );
  const [url, setUrl] = useState(existing?.url || '');
  const [file, setFile] = useState<File | null>(null);
  const [usageType, setUsageType] = useState<'MANDATORY' | 'REFERENCE'>(existing?.usage_type || 'MANDATORY');
  const [tagInput, setTagInput] = useState((existing?.tags || []).join(', '));
  const [description, setDescription] = useState(existing?.description || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleFilePick = (f: File | null) => {
    setErr(null);
    setFile(f);
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) {
      setErr('Tệp vượt quá giới hạn 15 MB.');
      return;
    }
    const baseName = f.name.replace(/\.[^.]+$/, '');
    if (!title.trim()) setTitle(baseName);
    const ext = f.name.split('.').pop()?.toLowerCase() || '';
    if (ext === 'pdf') setResourceType('PDF');
    else if (ext === 'mp4' || ext === 'webm') setResourceType('VIDEO');
    else setResourceType('FILE');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked) return;
    setErr(null);
    if (!isEditing && mode === 'UPLOAD') {
      if (!file) {
        setErr('Vui lòng chọn tệp tài liệu từ máy.');
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        setErr('Tệp vượt quá giới hạn 15 MB.');
        return;
      }
    }
    setBusy(true);
    try {
      const parsedTags = tagInput.split(',').map((t) => t.trim()).filter(Boolean);
      if (existing) {
        const patch: Record<string, unknown> = {
          lesson_id: picked.lessonId,
          node_level: 'LESSON',
          title: title.trim(),
          usage_type: usageType,
          tags: parsedTags,
          description: description.trim(),
        };
        if (isExternalExisting) {
          patch.resource_type = resourceType;
          patch.url = url.trim();
        }
        await masterApi.updateResourceBankItem(existing.id, patch);
      } else if (mode === 'UPLOAD' && file) {
        const data_base64 = await readFileAsBase64(file);
        await masterApi.createResourceBankItem({
          course_id: picked.courseId,
          lesson_id: picked.lessonId,
          node_level: 'LESSON',
          title: title.trim() || file.name,
          resource_type: resourceType === 'LINK' ? 'FILE' : resourceType,
          file_name: file.name,
          data_base64,
          usage_type: usageType,
          tags: parsedTags,
          description: description.trim(),
        });
      } else {
        await masterApi.createResourceBankItem({
          course_id: picked.courseId,
          lesson_id: picked.lessonId,
          node_level: 'LESSON',
          title: title.trim(),
          resource_type: resourceType,
          url: url.trim(),
          usage_type: usageType,
          tags: parsedTags,
          description: description.trim(),
        });
      }
      onSaved();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={existing ? 'Chỉnh sửa tài liệu' : 'Đẩy / Thêm tài liệu vào ngân hàng'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="rb-create-form" loading={busy}>
            {existing ? 'Cập nhật tài liệu' : mode === 'UPLOAD' ? 'Tải lên tài liệu' : 'Lưu tài liệu'}
          </Btn>
        </>
      }
    >
      <form id="rb-create-form" className="t-form-grid" onSubmit={submit}>
        <LessonTargetSelect options={options} value={lessonId} onChange={setLessonId} />

        {!isEditing && (
          <div className="t-field t-field--wide" style={{ gap: 8 }}>
            <span className="t-field__label">Nguồn tài liệu</span>
            <SegmentedControl<'UPLOAD' | 'LINK'>
              ariaLabel="Chọn nguồn tài liệu"
              value={mode}
              onChange={(nextMode) => {
                setMode(nextMode);
                if (nextMode === 'UPLOAD' && resourceType === 'LINK') setResourceType('PDF');
                if (nextMode === 'LINK') setResourceType('LINK');
              }}
              options={[
                { value: 'UPLOAD', label: 'Tải tệp từ máy' },
                { value: 'LINK', label: 'Gắn liên kết URL' },
              ]}
            />
          </div>
        )}

        <Field label="Tên tài liệu" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
        </Field>
        <Field label="Phân loại tài liệu">
          <UiSelect className="t-input" value={usageType} onChange={(e) => setUsageType(e.target.value as 'MANDATORY' | 'REFERENCE')}>
            <option value="MANDATORY">Bắt buộc (Học tập chính quy)</option>
            <option value="REFERENCE">Tham khảo (Đọc thêm)</option>
          </UiSelect>
        </Field>
        <Field label="Tag tùy chọn (phân tách bằng dấu phẩy)">
          <input className="t-input" value={tagInput} onChange={(e) => setTagInput(e.target.value)} placeholder="VD: Slide, Đề cương, Đọc thêm" />
        </Field>

        {isEditing ? (
          isExternalExisting ? (
            <>
              <Field label="Loại tài liệu">
                <UiSelect className="t-input" value={resourceType} onChange={(e) => setResourceType(e.target.value as 'LINK' | 'VIDEO' | 'PDF' | 'FILE')}>
                  <option value="LINK">Liên kết web</option>
                  <option value="PDF">Tài liệu PDF</option>
                  <option value="VIDEO">Video</option>
                  <option value="FILE">Tài liệu khác</option>
                </UiSelect>
              </Field>
              <Field label="Đường dẫn URL (https://...)" required>
                <input type="url" className="t-input" value={url} onChange={(e) => setUrl(e.target.value)} required />
              </Field>
            </>
          ) : (
            <Field label="Tệp đã tải lên" wide>
              <input
                className="t-input"
                readOnly
                disabled
                value={
                  existing?.file_name
                    ? `${existing.file_name}${existing.file_size_bytes ? ` (${fmtBytes(existing.file_size_bytes)})` : ''}`
                    : existing?.resource_type || 'Tệp đính kèm'
                }
              />
            </Field>
          )
        ) : mode === 'UPLOAD' ? (
          <Field label="Chọn tệp tài liệu (PDF, Word, Excel, Slide, Ảnh, MP4 — tối đa 15 MB)" required wide>
            <input
              type="file"
              className="t-input"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.zip,.png,.jpg,.jpeg,.mp4,.webm"
              onChange={(e) => handleFilePick(e.target.files?.[0] || null)}
              required
            />
            {file && (
              <span className="t-field__hint tabular-nums">
                Đã chọn: {file.name} ({fmtBytes(file.size)})
              </span>
            )}
          </Field>
        ) : (
          <>
            <Field label="Loại tài liệu">
              <UiSelect className="t-input" value={resourceType} onChange={(e) => setResourceType(e.target.value as 'LINK' | 'VIDEO' | 'PDF' | 'FILE')}>
                <option value="LINK">Liên kết web</option>
                <option value="PDF">Tài liệu PDF</option>
                <option value="VIDEO">Video</option>
                <option value="FILE">Tài liệu khác</option>
              </UiSelect>
            </Field>
            <Field label="Đường dẫn URL (https://...)" required>
              <input type="url" className="t-input" value={url} onChange={(e) => setUrl(e.target.value)} required />
            </Field>
          </>
        )}

        <Field label="Mô tả" wide>
          <textarea className="t-input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};

// =========================================================================
// NGÂN HÀNG BÀI KIỂM TRA (Chỉ thuộc Ngân hàng học liệu, lấy câu hỏi từ Ngân hàng câu hỏi)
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

const ExamTemplateBankPanel: React.FC<{
  courses: BankTreeCourse[];
  lessonOptions: LeafLessonOption[];
  scopedLessonOptions: LeafLessonOption[];
  defaultLessonId: string;
  selectedNode: BankTreeSelectedNode;
  onOpenMobileTree?: () => void;
  onOpenWorkflow?: (assetId: string) => void;
  reloadNonce?: number;
  onChanged?: () => void;
}> = ({
  courses,
  lessonOptions,
  scopedLessonOptions,
  defaultLessonId,
  selectedNode,
  onOpenMobileTree,
  onOpenWorkflow,
  reloadNonce: externalReloadNonce = 0,
  onChanged,
}) => {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const dq = useDebounced(search, 250);
  const [scopeFilter, setScopeFilter] = useState<'' | ExamScopeType>('');
  const [workflowFilter, setWorkflowFilter] = useState<'' | AssetWorkflowStatus>('');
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
        bank_scope: 'TEACHING_BANK',
        course_id: selectedNode.level !== 'ALL' ? selectedNode.courseId : undefined,
        topic_id: selectedNode.level === 'TOPIC' ? selectedNode.topicId : undefined,
        chapter_id: selectedNode.level === 'CHAPTER' ? selectedNode.chapterId : undefined,
        lesson_id: selectedNode.level === 'LESSON' ? selectedNode.lessonId : undefined,
        scope_type: scopeFilter || undefined,
        workflow_status: workflowFilter || undefined,
        q: dq.trim() || undefined,
        page,
        page_size: pageSizeState,
      }),
    [selectedNode, scopeFilter, workflowFilter, dq, page, pageSizeState, reloadNonce, externalReloadNonce]
  );

  useEffect(() => {
    setPage(1);
  }, [selectedNode, scopeFilter, workflowFilter, dq]);

  const items = listReq.data?.items || [];
  const total = listReq.data?.total || 0;
  const pageSize = listReq.data?.page_size || pageSizeState;

  const scopeHeading = useMemo(() => {
    if (selectedNode.level === 'ALL') return 'Tất cả bài kiểm tra Kho Giảng dạy';
    if (selectedNode.level === 'COURSE') return `Tất cả bài kiểm tra môn ${selectedNode.title}`;
    return selectedNode.title;
  }, [selectedNode]);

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

      <div className="trn-toolbar-row">
        <div className="em-qb-filters-3">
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
            aria-label="Lọc theo phạm vi gắn kết"
          >
            <option value="">Tất cả phạm vi</option>
            <option value="COURSE">Toàn môn học</option>
            <option value="TOPIC">Theo Chủ đề</option>
            <option value="CHAPTER">Theo Chương</option>
            <option value="LESSON">Theo Bài học</option>
          </UiSelect>
          <UiSelect
            className="t-input"
            value={workflowFilter}
            onChange={(e) => setWorkflowFilter(e.target.value as '' | AssetWorkflowStatus)}
            aria-label="Lọc theo trạng thái quy trình"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="OFFICIAL">Chính thức</option>
            <option value="APPROVED">Đã duyệt</option>
            <option value="REVIEW">Chờ thẩm định</option>
            <option value="DRAFT">Bản nháp</option>
            <option value="REJECTED">Cần chỉnh sửa</option>
          </UiSelect>
        </div>
        <FilterChipBar
          inline
          chips={[
            ...(scopeFilter
              ? [{ key: 'scope', label: 'Phạm vi', valueLabel: EXAM_SCOPE_LABELS[scopeFilter] || scopeFilter, onRemove: () => setScopeFilter('') }]
              : []),
            ...(workflowFilter
              ? [{ key: 'status', label: 'Trạng thái', valueLabel: label('assetWorkflow', workflowFilter), onRemove: () => setWorkflowFilter('') }]
              : []),
          ]}
          onResetAll={() => {
            setScopeFilter('');
            setWorkflowFilter('');
          }}
        />
      </div>

      {listReq.loading && items.length === 0 && <Loading rows={4} />}
      {Boolean(listReq.error) && <ErrorState error={listReq.error} onRetry={listReq.reload} />}

      {!listReq.loading && !listReq.error && items.length === 0 && (
        <EmptyState
          title="Chưa có bài kiểm tra nào trong phạm vi này"
          text='Nhấn "+ Thêm bài kiểm tra" để tạo bài kiểm tra từ Ngân hàng câu hỏi.'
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
              style={{ tableLayout: 'fixed', width: '100%', minWidth: 980 }}
            >
              <colgroup>
                <col />
                <col style={{ width: '21%' }} />
                <col style={{ width: 128 }} />
                <col style={{ width: 78 }} />
                <col style={{ width: 90 }} />
                <col style={{ width: 132 }} />
                <col style={{ width: 156 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Tên bài kiểm tra</th>
                  <th>Phạm vi gắn kết</th>
                  <th className="t-num-col t-nowrap">Thời lượng (phút)</th>
                  <th className="t-num-col t-nowrap">Số câu</th>
                  <th className="center t-nowrap">Bắt buộc</th>
                  <th className="t-nowrap">Trạng thái</th>
                  <th className="t-actions-col t-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((tpl) => {
                  const scopeInfo = getExamScopeBinding(tpl);
                  const wfStatus = tpl.workflow_status || 'DRAFT';
                  const qCount = getExamTemplateQuestionsCount(tpl);
                  return (
                    <tr
                      key={tpl.id}
                      className="em-clickable-row"
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('button, a, input')) return;
                        setDetailItem(tpl);
                      }}
                    >
                      <td style={{ fontSize: 13 }}><MathText text={tpl.title} />
                      </td>
                      <td style={{ fontSize: 13 }}>
                        <div className="trn-cell-stack" style={{ gap: 2 }}>
                          <span style={{ fontSize: 13 }}>{scopeInfo.primary}</span>
                          {scopeInfo.secondary && (
                            <span className="t-muted" style={{ fontSize: 11 }}>
                              {scopeInfo.secondary}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>
                        {tpl.time_limit_minutes}
                      </td>
                      <td className="t-num-col tabular-nums" style={{ fontSize: 13 }}>
                        {qCount}
                      </td>
                      <td className="center" style={{ fontSize: 13 }}>
                        <MandatoryMark value={tpl.is_mandatory} />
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
                          {tpl.asset_id && onOpenWorkflow ? (
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => onOpenWorkflow(tpl.asset_id!)}
                              aria-label={`Quy trình & phiên bản: ${tpl.title}`}
                              title="Quy trình duyệt & phiên bản"
                            >
                              <IconHistory size={15} />
                            </button>
                          ) : wfStatus !== 'OFFICIAL' && tpl.can_approve ? (
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--success"
                              onClick={() => setApproveTarget({ item: tpl, action: 'APPROVE' })}
                              aria-label={`Phê duyệt bài kiểm tra ${tpl.title}`}
                              title="Phê duyệt bài kiểm tra"
                            >
                              <IconCheck size={15} />
                            </button>
                          ) : null}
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
          onOpenWorkflow={
            onOpenWorkflow
              ? (assetId) => {
                  setDetailItem(null);
                  onOpenWorkflow(assetId);
                }
              : undefined
          }
          onWorkflowAction={(action) => {
            setApproveTarget({ item: detailItem, action });
          }}
        />
      )}

      {(createOpen || editingItem) && (
        <ExamTemplateFormModal
          options={
            editingItem
              ? lessonOptions.filter((o) => o.courseId === editingItem.course_id)
              : scopedLessonOptions
          }
          defaultLessonId={editingItem?.lesson_id || defaultLessonId}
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
  onOpenWorkflow?: (assetId: string) => void;
  onWorkflowAction: (action: 'SUBMIT_REVIEW' | 'APPROVE' | 'RETURN_DRAFT') => void;
}> = ({ item, onClose, onEdit, onOpenWorkflow, onWorkflowAction }) => {
  const detailReq = useAsync(
    () => masterApi.getCourseExamTemplateDetail(item.course_id, item.id),
    [item.course_id, item.id]
  );
  const data: CourseExamTemplateDetail = detailReq.data || item;
  const scopeInfo = getExamScopeBinding(data);
  const wfStatus = data.workflow_status || 'DRAFT';
  const qCount = getExamTemplateQuestionsCount(data);
  const questions = Array.isArray(detailReq.data?.questions) ? detailReq.data!.questions! : [];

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
            {data.asset_id && onOpenWorkflow ? (
              <Btn variant="secondary" icon={<IconHistory size={14} />} onClick={() => onOpenWorkflow(data.asset_id!)}>
                Quy trình duyệt &amp; phiên bản
              </Btn>
            ) : (
              <>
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
              </>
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
          <span className="t-info-item__label">Phạm vi gắn kết</span>
          <span className="t-info-item__value" style={{ fontSize: 13 }}>
            {scopeInfo.primary}
            {scopeInfo.secondary ? ` (${scopeInfo.secondary})` : ''}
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
          <span className="t-info-item__label">Bắt buộc</span>
          <span className="t-info-item__value" style={{ fontSize: 13 }}>
            <MandatoryMark value={data.is_mandatory} />
          </span>
        </div>
        <div className="t-info-item">
          <span className="t-info-item__label">Cách tính điểm</span>
          <span className="t-info-item__value" style={{ fontSize: 13 }}>
            {EXAM_SCORING_LABELS[data.scoring_policy] || 'Điểm cao nhất'}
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
          <strong style={{ fontSize: 13 }}>Danh sách câu hỏi ({questions.length})</strong>
          <span className="t-muted" style={{ fontSize: 11 }}>
            {data.shuffle_questions ? 'Có xáo trộn câu hỏi' : 'Giữ nguyên thứ tự câu'}
          </span>
        </div>

        {detailReq.loading && !detailReq.data ? (
          <Loading rows={3} />
        ) : detailReq.error ? (
          <ErrorState error={detailReq.error} onRetry={detailReq.reload} />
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
                    <span>{EXAM_DIFFICULTY_LABELS[qItem.difficulty] || qItem.difficulty}</span>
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

const ExamTemplateFormModal: React.FC<{
  options: LeafLessonOption[];
  defaultLessonId: string;
  existing: CourseExamTemplateItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ options, defaultLessonId, existing, onClose, onSaved }) => {
  const toast = useToast();
  const isEditing = Boolean(existing);

  const [lessonId, setLessonId] = useState(
    () =>
      (existing?.lesson_id && options.some((o) => o.lessonId === existing.lesson_id)
        ? existing.lesson_id
        : defaultLessonId && options.some((o) => o.lessonId === defaultLessonId)
          ? defaultLessonId
          : options[0]?.lessonId) || ''
  );

  const activeLesson = useMemo(
    () => options.find((o) => o.lessonId === lessonId) || options[0] || null,
    [options, lessonId]
  );
  const courseId = activeLesson?.courseId || existing?.course_id || '';

  const [outcomeIds, setOutcomeIds] = useState<string[]>(existing?.outcome_ids || []);
  const [title, setTitle] = useState(existing?.title || '');
  const [description, setDescription] = useState(existing?.description || '');
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>(existing?.question_ids || []);
  const [questionSearch, setQuestionSearch] = useState('');

  const [timeLimitMinutes, setTimeLimitMinutes] = useState(String(existing?.time_limit_minutes ?? 45));
  const [maxAttempts, setMaxAttempts] = useState(String(existing?.max_attempts ?? 3));
  const [scoringPolicy, setScoringPolicy] = useState<ScoringPolicy>(existing?.scoring_policy || 'HIGHEST');
  const [passScorePct, setPassScorePct] = useState(String(existing?.pass_score_pct ?? 50));
  const [shuffleQuestions, setShuffleQuestions] = useState(existing?.shuffle_questions ?? true);
  const [isMandatory, setIsMandatory] = useState(existing?.is_mandatory ?? true);
  const [saving, setSaving] = useState(false);

  const questionsReq = useAsync(
    () =>
      courseId
        ? masterApi.listQuestionBank({
            course_id: courseId,
            bank_scope: 'TEACHING_BANK',
            page: 1,
            page_size: 100,
          })
        : Promise.resolve(null),
    [courseId]
  );

  const filteredQuestions = useMemo(() => {
    const raw = (questionsReq.data?.items || []) as BankQuestionRow[];
    const needle = questionSearch.trim().toLowerCase();
    if (!needle) return raw;
    return raw.filter((q) => q.prompt.toLowerCase().includes(needle));
  }, [questionsReq.data?.items, questionSearch]);

  const handleLessonChange = (nextLessonId: string) => {
    const nextOption = options.find((o) => o.lessonId === nextLessonId);
    if (nextOption && nextOption.courseId !== courseId) {
      setSelectedQuestionIds([]);
      setOutcomeIds([]);
    }
    setLessonId(nextLessonId);
  };

  const toggleQuestionId = (qId: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLesson || !courseId) {
      toast({ tone: 'error', title: 'Vui lòng chọn Bài học gắn kết' });
      return;
    }
    if (title.trim().length < 3) {
      toast({ tone: 'error', title: 'Tên bài kiểm tra cần tối thiểu 3 ký tự' });
      return;
    }
    if (selectedQuestionIds.length === 0) {
      toast({ tone: 'error', title: 'Vui lòng chọn ít nhất 1 câu hỏi ngân hàng' });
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
          title: title.trim(),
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
          title: title.trim(),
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
      toast({ tone: 'error', title: 'Không lưu được bài kiểm tra', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={isEditing ? 'Chỉnh sửa bài kiểm tra mẫu' : 'Tạo bài kiểm tra (Ngân hàng học liệu)'}
      onClose={onClose}
      width={800}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={saving}>Hủy</Btn>
          <Btn type="submit" form="exam-template-bank-form" variant="primary" loading={saving} disabled={!activeLesson}>
            {isEditing ? 'Lưu thay đổi' : 'Lưu bài kiểm tra'}
          </Btn>
        </>
      }
    >
      <form id="exam-template-bank-form" className="t-form-grid" onSubmit={(e) => void handleSubmit(e)}>
        <LessonTargetSelect options={options} value={lessonId} onChange={handleLessonChange} />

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
            placeholder="Ghi chú nội dung ôn tập, phạm vi kiến thức hoặc quy chế..."
          />
        </Field>

        <div className="t-field t-field--wide" style={{ gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span className="t-field__label">
              Câu hỏi từ Ngân hàng câu hỏi ({selectedQuestionIds.length} đã chọn)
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
                        <span>{EXAM_DIFFICULTY_LABELS[qItem.difficulty] || 'Trung bình'}</span>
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
