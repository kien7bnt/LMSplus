/**
 * Kho giảng dạy (TEACHING_BANK) & Bộ điều phối sang Kho khảo thí (EXAM_BANK):
 * - Kho giảng dạy (4 tab):
 *   1. Ngân hàng câu hỏi (dùng chung khung QuestionBankEduMatePanel, dữ liệu TEACHING_BANK)
 *   2. Ngân hàng bài tập/kiểm tra (AssignmentsExamsTab — gồm Bài tập & Bài kiểm tra)
 *   3. Ma trận kiểm tra (dùng chung khung BlueprintBankTab, dữ liệu TEACHING_BANK)
 *   4. Ngân hàng tài liệu (ResourcesBankTab)
 * - Kho khảo thí (3 tab): ủy quyền cho ExamBankWorkspace trong ExamBankPanels.tsx.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AssetWorkflowStatus,
  BankQuestionRow,
  BankScope,
  QuestionDifficulty,
  QuestionType,
  masterApi,
  teachingApi,
} from '../../api';
import { BankFolderTreeSidebar, BankTreeSelectedNode } from '../../components/BankFolderTreeSidebar';
import { DuplicateScannerModal } from './tabs/question-bank/DuplicateScannerModal';
import { IconPlus } from '../../components/Icons';
import { QuestionBankEduMatePanel } from './tabs/question-bank/QuestionBankEduMatePanel';
import { QuestionDesignerModal } from './tabs/question-bank/QuestionDesignerModal';
import { QuestionDetailDrawer } from './tabs/question-bank/QuestionDetailDrawer';
import { QuickImportQuestionsModal } from './tabs/question-bank/QuickImportQuestionsModal';
import { Btn, ConfirmDialog, Modal, Tabs, errMsg, useAsync, useDebounced, useToast } from '../../ui';
import {
  AssetDetailAndWorkflowModal,
  SimpleCourseOption,
  WorkflowConfigModal,
} from './BankWorkflowAndSharingPanels';
import { ExamBankSubTab, ExamBankWorkspace } from './ExamBankPanels';
import {
  AssessmentsSubView,
  AssignmentDetailModal,
  AssignmentsExamsTab,
  getAssignmentQuestionCount,
} from './tabs/AssignmentsExamsTab';
import { BlueprintBankTab } from './tabs/BlueprintBankTab';
import { ResourcesBankTab } from './tabs/ResourcesBankTab';
import type { LeafLessonOption } from './tabs/shared';

export { AssignmentDetailModal, getAssignmentQuestionCount };

type TeachingBankTab = 'questions' | 'assessments' | 'blueprints' | 'resources';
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
    next.delete('tab');
    next.delete('view');
    setSearchParams(next, { replace: true });
  };

  const rawTabParam = searchParams.get('tab');
  const rawViewParam = searchParams.get('view');

  const teachingTab: TeachingBankTab =
    rawTabParam === 'assessments' || rawTabParam === 'assignments' || rawTabParam === 'exam_templates'
      ? 'assessments'
      : rawTabParam === 'blueprints'
        ? 'blueprints'
        : rawTabParam === 'resources'
          ? 'resources'
          : 'questions';

  const assessmentsView: AssessmentsSubView =
    rawTabParam === 'exam_templates' || rawViewParam === 'exam_templates'
      ? 'exam_templates'
      : rawTabParam === 'assignments' || rawViewParam === 'assignments'
        ? 'assignments'
        : 'all';

  const examTabFromUrl: ExamBankSubTab =
    rawTabParam === 'blueprints' || rawTabParam === 'paper_sets' ? rawTabParam : 'questions';

  const setTeachingTab = (nextTab: TeachingBankTab) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'questions') next.delete('tab');
    else next.set('tab', nextTab);
    next.delete('view');
    setSearchParams(next, { replace: true });
  };

  const setAssessmentsView = (nextView: AssessmentsSubView) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'assessments');
    if (nextView === 'all') next.delete('view');
    else next.set('view', nextView);
    setSearchParams(next, { replace: true });
  };

  const setExamTab = (nextTab: ExamBankSubTab) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'questions') next.delete('tab');
    else next.set('tab', nextTab);
    next.delete('view');
    setSearchParams(next, { replace: true });
  };

  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });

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

  const [selected, setSelected] = useState<SelectedNode>({ level: 'ALL' });
  const [workflowAssetId, setWorkflowAssetId] = useState<string | null>(null);
  const [workflowConfigOpen, setWorkflowConfigOpen] = useState(false);
  const [teachingReloadNonce, setTeachingReloadNonce] = useState(0);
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
  const [detailReturnAction, setDetailReturnAction] = useState<(() => void) | null>(null);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [duplicateDefaultPrompt, setDuplicateDefaultPrompt] = useState('');

  const [createQuestionOpen, setCreateQuestionOpen] = useState(false);
  const [createQuestionScope, setCreateQuestionScope] = useState<BankScope | null>(null);
  const [editingQuestion, setEditingQuestion] = useState<BankQuestionRow | null>(null);
  const [importQuestionOpen, setImportQuestionOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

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
    const base: Record<string, string | number | undefined> = {
      bank_scope: 'TEACHING_BANK',
      q: dq,
      page,
      page_size: pageSize,
    };
    if (difficultyFilter) base.difficulty = difficultyFilter;
    if (questionTypeFilter) base.question_type = questionTypeFilter;
    if (calibrationFilter !== 'all') base.calibration_status = calibrationFilter;
    if (workflowFilter) base.workflow_status = workflowFilter;
    if (selected.level === 'ALL' && embeddedCourseId) base.course_id = embeddedCourseId;
    if (selected.level === 'COURSE') base.course_id = selected.courseId;
    if (selected.level === 'TOPIC') {
      base.course_id = selected.courseId;
      base.topic_id = selected.topicId;
    }
    if (selected.level === 'CHAPTER') {
      base.course_id = selected.courseId;
      base.chapter_id = selected.chapterId;
    }
    if (selected.level === 'LESSON') {
      base.course_id = selected.courseId;
      base.lesson_id = selected.lessonId;
    }
    return base;
  }, [selected, embeddedCourseId, dq, page, pageSize, difficultyFilter, questionTypeFilter, calibrationFilter, workflowFilter]);

  const questionsRes = useAsync(
    () =>
      bankScope === 'TEACHING_BANK' && teachingTab === 'questions'
        ? masterApi.listQuestionBank(filterParams)
        : Promise.resolve(null),
    [bankScope, teachingTab, filterParams, teachingReloadNonce]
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
  const isPersonalOnly = useMemo(() => {
    const roles = meRes.data?.user?.roles || [];
    return roles.includes('PERSONAL_TEACHER') && !roles.some((r) => ['ADMIN', 'SUPER_ADMIN', 'ACADEMIC_STAFF', 'HEAD_OF_DEPARTMENT', 'INSTRUCTOR'].includes(r));
  }, [meRes.data]);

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

  const teachingVaultStats = useMemo(() => {
    const crs = teachingTreeRes.data?.courses || [];
    return {
      questions: crs.reduce((s, c) => s + (c.questions_count || 0), 0),
      assignments: crs.reduce((s, c) => s + (c.assignments_count || 0), 0),
      examTemplates: crs.reduce((s, c) => s + (c.exam_templates_count || 0), 0),
      blueprints: crs.reduce((s, c) => s + (c.blueprints_count || 0), 0),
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
    setTeachingReloadNonce((n) => n + 1);
  };

  const selectedCourseIdForModals =
    selected.level !== 'ALL' ? (selected as { courseId?: string }).courseId || embeddedCourseId || '' : embeddedCourseId || '';

  return (
    <div className={embeddedCourseId ? 't-embedded-banks' : 't-page'}>
      {!embeddedCourseId && (
        <div className="em-header-bar">
          <div className="em-header-title">
            <div>
              <h1>{bankScope === 'EXAM_BANK' ? 'Kho khảo thí' : 'Kho giảng dạy'}</h1>
              <p className="em-qb-subheading">
                {bankScope === 'EXAM_BANK'
                  ? 'Quản lý câu hỏi thi, ma trận đề thi và bộ đề thi chính thức.'
                  : isPersonalOnly
                    ? 'Câu hỏi, bài tập/kiểm tra và học liệu cá nhân gắn trực tiếp với môn học và buổi dạy của bạn.'
                    : 'Quản lý câu hỏi, bài tập/kiểm tra, ma trận kiểm tra và tài liệu đồng bộ theo đề cương.'}
              </p>
            </div>
          </div>
          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            {/* Bỏ cấu hình phân cấp duyệt: giảng viên chỉnh sửa và xóa trực tiếp */}
            {bankScope === 'EXAM_BANK' && (
              <Btn
                variant="secondary"
                onClick={() => {
                  setCreateQuestionScope('EXAM_BANK');
                  setCreateQuestionOpen(true);
                }}
                icon={<IconPlus size={16} />}
              >
                Tạo câu hỏi khảo thí
              </Btn>
            )}
          </div>
        </div>
      )}

      {/* Bộ chọn 2 kho độc lập chỉ hiện khi không khóa phạm vi (fallback tương thích ngược) */}
      {!lockedScope && (
        <div className="em-vault-grid" role="tablist" aria-label="Chọn giữa Kho giảng dạy và Kho khảo thí">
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
                  <div className="em-vault-card__title">1. Kho giảng dạy (Học liệu, Bài tập/Kiểm tra &amp; Tài liệu)</div>
                  <div className="em-vault-card__rule">Nháp → Gắn vào bài học đang soạn → Chính thức khi ban hành môn học</div>
                </div>
              </div>
              <span className={`em-vault-badge ${bankScope === 'TEACHING_BANK' ? 'is-active' : ''}`}>
                {bankScope === 'TEACHING_BANK' ? 'Đang chọn' : 'Chuyển sang'}
              </span>
            </div>
            <div className="em-vault-card__metrics tabular-nums">
              <span><strong>{teachingVaultStats.questions}</strong> câu hỏi</span>
              <span>·</span>
              <span><strong>{teachingVaultStats.assignments + teachingVaultStats.examTemplates}</strong> bài tập/kiểm tra</span>
              <span>·</span>
              <span><strong>{teachingVaultStats.blueprints}</strong> ma trận kiểm tra</span>
              <span>·</span>
              <span><strong>{teachingVaultStats.resources}</strong> tài liệu</span>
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
                  <div className="em-vault-card__title">2. Kho khảo thí (Câu hỏi thi, Ma trận đề thi &amp; Đề thi)</div>
                  <div className="em-vault-card__rule">Tạo, chỉnh sửa, sinh đề và xóa trực tiếp theo quyền biên tập</div>
                </div>
              </div>
              <span className={`em-vault-badge ${bankScope === 'EXAM_BANK' ? 'is-active' : ''}`}>
                {bankScope === 'EXAM_BANK' ? 'Đang chọn' : 'Chuyển sang'}
              </span>
            </div>
            <div className="em-vault-card__metrics tabular-nums">
              <span><strong>{examVaultStats.questions}</strong> câu thi ({examVaultStats.officialQuestions} chính thức)</span>
              <span>·</span>
              <span><strong>{examVaultStats.blueprints}</strong> ma trận đề thi</span>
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
          lockedCourseId={embeddedCourseId}
          editableCourseIds={editableCourseIds}
          activeTab={examTabFromUrl}
          onTabChange={(next) => {
            setExamTab(next);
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
            activeTab={teachingTab}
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
              active={teachingTab}
              onChange={(t) => {
                setTeachingTab(t as TeachingBankTab);
                setPage(1);
              }}
              tabs={[
                { id: 'questions', label: 'Ngân hàng câu hỏi' },
                { id: 'assessments', label: 'Ngân hàng bài tập/kiểm tra' },
                { id: 'blueprints', label: 'Ma trận kiểm tra' },
                { id: 'resources', label: 'Ngân hàng tài liệu' },
              ]}
            />

            {teachingTab === 'questions' ? (
              <QuestionBankEduMatePanel
                bankScope="TEACHING_BANK"
                isPersonalOnly={isPersonalOnly}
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
                    message: 'Câu hỏi sẽ bị xóa khỏi Kho giảng dạy nếu chưa khóa quy trình.',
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
            ) : teachingTab === 'assessments' ? (
              <AssignmentsExamsTab
                embeddedCourseId={embeddedCourseId}
                isPersonalOnly={isPersonalOnly}
                selectedNode={selected}
                treeCourses={treeRes.data?.courses || []}
                editableCourseIds={editableCourseIds}
                lessonOptions={lessonOptions}
                scopedLessonOptions={scopedLessonOptions}
                defaultLessonId={defaultModalLessonId}
                canCreateAny={canCreateAny}
                treeLoading={treeRes.loading}
                reloadNonce={teachingReloadNonce}
                initialView={assessmentsView}
                onViewChange={setAssessmentsView}
                onReload={reloadAll}
                onOpenMobileTree={() => setMobileTreeOpen(true)}
                onOpenWorkflow={(assetId, onReturn) => {
                  setDetailReturnAction(onReturn ? () => onReturn : null);
                  setWorkflowAssetId(assetId);
                }}
              />
            ) : teachingTab === 'blueprints' ? (
              <BlueprintBankTab
                bankScope="TEACHING_BANK"
                courses={courseOptions}
                lockedCourseId={embeddedCourseId}
                selectedNode={selected}
                editableCourseIds={editableCourseIds}
                reloadNonce={teachingReloadNonce}
                onReload={reloadAll}
                onOpenMobileTree={() => setMobileTreeOpen(true)}
                onOpenWorkflow={(assetId) => setWorkflowAssetId(assetId)}
              />
            ) : (
              <ResourcesBankTab
                embeddedCourseId={embeddedCourseId}
                selectedNode={selected}
                treeCourses={treeRes.data?.courses || []}
                editableCourseIds={editableCourseIds}
                lessonOptions={lessonOptions}
                scopedLessonOptions={scopedLessonOptions}
                defaultLessonId={defaultModalLessonId}
                canCreateAny={canCreateAny}
                treeLoading={treeRes.loading}
                reloadNonce={teachingReloadNonce}
                onReload={reloadAll}
                onOpenMobileTree={() => setMobileTreeOpen(true)}
                onOpenWorkflow={(assetId) => setWorkflowAssetId(assetId)}
              />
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
          defaultTopicId={
            editingQuestion?.topic_id ||
            (selected.level === 'TOPIC' || selected.level === 'CHAPTER' || selected.level === 'LESSON'
              ? selected.topicId || ''
              : '')
          }
          defaultChapterId={
            editingQuestion?.chapter_id ||
            (selected.level === 'CHAPTER' || selected.level === 'LESSON' ? selected.chapterId || '' : '')
          }
          defaultLessonId={editingQuestion?.lesson_id || defaultModalLessonId}
          lockedCourseId={embeddedCourseId}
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
        lessonOptions={embeddedCourseId ? lessonOptions.filter((l) => l.courseId === embeddedCourseId) : lessonOptions}
        defaultCourseId={selectedCourseIdForModals || courseOptions[0]?.id || ''}
        defaultTopicId={
          selected.level === 'TOPIC' || selected.level === 'CHAPTER' || selected.level === 'LESSON'
            ? selected.topicId || ''
            : ''
        }
        defaultChapterId={selected.level === 'CHAPTER' || selected.level === 'LESSON' ? selected.chapterId || '' : ''}
        defaultLessonId={defaultModalLessonId}
        lockedCourseId={embeddedCourseId}
        onClose={() => setImportQuestionOpen(false)}
        onImported={(cnt) => {
          setImportQuestionOpen(false);
          push(
            `Đã import ${cnt} câu hỏi vào ${bankScope === 'EXAM_BANK' ? 'Kho khảo thí' : 'Kho giảng dạy'}`,
            '',
            'success'
          );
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
            message: 'Câu hỏi sẽ bị xóa khỏi Kho giảng dạy nếu chưa khóa quy trình.',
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

      {mobileTreeOpen && (
        <Modal title="Chọn nhánh đề cương" onClose={() => setMobileTreeOpen(false)} width={440}>
          <BankFolderTreeSidebar
            bankScope={bankScope}
            activeTab={bankScope === 'EXAM_BANK' ? examTabFromUrl : teachingTab}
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
