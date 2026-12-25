import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AssignmentSubmissionType, ClassAssignmentItem, ClassDetail, ClassExamItem, ClassQuizAnalytics, DeliveryMode,
  EnrollResult, EnrollmentSource, GradeAppealItem, masterApi, QuestionType, RubricItem, RubricScoreItem,
  saveBlob, SessionSummary, teachingApi, VirtualProviderType,
} from '../../api';
import { attendanceLink, SessionRow, virtualSessionLink } from '../../components/SessionRow';
import {
  LatexInputControl,
  LatexOptionTarget,
  LatexOptionsAssistant,
  MathText,
} from '../../components/LatexSupport';
import { Badge, Btn, Card, ConfirmDialog, EmptyState, ErrorState, Field, Loading, Modal, ProgressMeter, SearchInput, StatCard, Tone,
  displayClassTitle, errMsg, fmtDate, fmtDateTime, fmtPct, fmtScore, fmtTime, fmtWeekday, fromDateTimeLocal, label, todayVn, toDateTimeLocal, useAsync, useToast, UiSelect } from '../../ui';
import { ClassLeaveRequestsPanel } from '../schedule/LeaveRequestsPage';
import { CourseContentSection } from './ClassRosterAndContentTabs';
import { BankQuestionAttachment, BankQuestionPicker, extractBankQuestionAttachments, mergeInstructionsWithQuestions } from '../../components/BankQuestionPicker';
import { IconCalendar, IconClipboard, IconEdit, IconEye, IconPlus, IconTrash } from '../../components/Icons';
import { OutcomeMultiSelectField } from '../../components/OutcomeHelpers';

// ------------------------------------------------------------------ Tabs: Kiểm tra, Bài tập lớp, Bảng điểm & Nâng cấp Snapshot

export const ClassExamsTab: React.FC<{ cls: ClassDetail }> = ({ cls }) => {
  const toast = useToast();
  const req = useAsync(() => masterApi.listClassExams(cls.id), [cls.id]);
  const [createOpen, setCreateOpen] = useState(false);
  const [attemptsExamId, setAttemptsExamId] = useState<string | null>(null);
  const [deleteExamTarget, setDeleteExamTarget] = useState<ClassExamItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [examOutcomeIds, setExamOutcomeIds] = useState<string[]>([]);
  const [timeLimit, setTimeLimit] = useState(30);
  const [maxAttempts, setMaxAttempts] = useState(2);
  const [passPct, setPassPct] = useState(60);
  const [publishNow, setPublishNow] = useState(true);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [isRandomizedPool, setIsRandomizedPool] = useState(false);
  const [questionsPerAttempt, setQuestionsPerAttempt] = useState<string>('');
  const [maxOverlapPct, setMaxOverlapPct] = useState(50);
  const [examSource, setExamSource] = useState<'MANUAL_BANK' | 'PAPER_SET' | 'BLUEPRINT'>('MANUAL_BANK');
  const [selectedPaperSetId, setSelectedPaperSetId] = useState('');
  const [selectedBlueprintId, setSelectedBlueprintId] = useState('');
  const [selectedBankIds, setSelectedBankIds] = useState<string[]>([]);
  const [customPrompt, setCustomPrompt] = useState('');
  const [customType, setCustomType] = useState<'SHORT_ANSWER' | 'SINGLE_CHOICE' | 'TRUE_FALSE' | 'FILL_BLANK'>('SINGLE_CHOICE');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [correctOpt, setCorrectOpt] = useState<'A' | 'B'>('A');
  const [tfCorrect, setTfCorrect] = useState<'true' | 'false'>('true');
  const [blankAccepted, setBlankAccepted] = useState('');
  const [customPoints, setCustomPoints] = useState(2);
  const [activeExamOptIdx, setActiveExamOptIdx] = useState(0);
  const examOptRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [saving, setSaving] = useState(false);
  const [syncingTemplates, setSyncingTemplates] = useState(false);
  const [scheduleExamTarget, setScheduleExamTarget] = useState<ClassExamItem | null>(null);
  const [schedOpenAt, setSchedOpenAt] = useState('');
  const [schedCloseAt, setSchedCloseAt] = useState('');
  const [schedTimeLimit, setSchedTimeLimit] = useState(30);
  const [schedMaxAttempts, setSchedMaxAttempts] = useState(1);
  const [schedBusy, setSchedBusy] = useState(false);

  const paperSetsReq = useAsync(
    () => (createOpen && cls.course?.id ? masterApi.listPaperSets({ course_id: cls.course.id, only_official: 1 }) : Promise.resolve(null)),
    [createOpen, cls.course?.id]
  );
  const blueprintsReq = useAsync(
    () => (createOpen && cls.course?.id ? masterApi.listExamBlueprints(cls.course.id) : Promise.resolve(null)),
    [createOpen, cls.course?.id]
  );
  const officialPaperSets = paperSetsReq.data?.items || [];
  const officialBlueprints = (blueprintsReq.data?.items || []).filter((b) => b.workflow_status === 'OFFICIAL');

  const bankReq = useAsync(
    async () => {
      if (!createOpen || !cls.course?.id) return null;
      const [teachingRes, examRes] = await Promise.all([
        masterApi.listQuestionBank({ course_id: cls.course.id, bank_scope: 'TEACHING_BANK', page_size: 100 }),
        masterApi.listQuestionBank({ course_id: cls.course.id, bank_scope: 'EXAM_BANK', only_official: 1, page_size: 100 }),
      ]);
      const merged = new Map<string, (typeof teachingRes.items)[number]>();
      for (const item of [...(examRes.items || []), ...(teachingRes.items || [])]) {
        if (!merged.has(item.id)) merged.set(item.id, item);
      }
      const items = Array.from(merged.values());
      return { ...teachingRes, items, total: items.length };
    },
    [createOpen, cls.course?.id]
  );
  const attemptsReq = useAsync(
    () => (attemptsExamId ? masterApi.listExamAttempts(attemptsExamId) : Promise.resolve(null)),
    [attemptsExamId]
  );

  const [gradingAttemptId, setGradingAttemptId] = useState<string | null>(null);
  const [gradeScores, setGradeScores] = useState<Record<string, string>>({});
  const [gradeFeedback, setGradeFeedback] = useState('');
  const [gradingBusy, setGradingBusy] = useState(false);

  const canManage = cls.capabilities.can_manage_class;
  const isDraftClass = cls.status === 'DRAFT';

  const handleSyncTemplates = async () => {
    setSyncingTemplates(true);
    try {
      const r = await masterApi.syncClassTemplates(cls.id);
      toast({
        tone: 'success',
        title: 'Đã đồng bộ mẫu từ môn học',
        detail: `Kế thừa mới: ${r.exams_inherited} bài kiểm tra, ${r.assignments_inherited} bài tập (trạng thái Bản nháp).`,
      });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không đồng bộ được mẫu', detail: errMsg(ex) });
    } finally {
      setSyncingTemplates(false);
    }
  };

  const openScheduleModal = (ex: ClassExamItem) => {
    setScheduleExamTarget(ex);
    setSchedOpenAt(ex.open_at ? ex.open_at.slice(0, 16) : '');
    setSchedCloseAt(ex.close_at ? ex.close_at.slice(0, 16) : '');
    setSchedTimeLimit(ex.time_limit_minutes || 30);
    setSchedMaxAttempts(ex.max_attempts || 1);
  };

  const saveScheduleAndPublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleExamTarget) return;
    setSchedBusy(true);
    try {
      await masterApi.updateExam(scheduleExamTarget.id, {
        open_at: schedOpenAt ? new Date(schedOpenAt).toISOString() : null,
        close_at: schedCloseAt ? new Date(schedCloseAt).toISOString() : null,
        time_limit_minutes: Number(schedTimeLimit) || scheduleExamTarget.time_limit_minutes,
        max_attempts: Number(schedMaxAttempts) || scheduleExamTarget.max_attempts,
        status: 'PUBLISHED',
      });
      toast({ tone: 'success', title: 'Đã lưu lịch thi và mở bài kiểm tra cho học viên' });
      setScheduleExamTarget(null);
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được bài kiểm tra', detail: errMsg(ex) });
    } finally {
      setSchedBusy(false);
    }
  };

  const createExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const bodyPayload: Record<string, unknown> = {
      title: title.trim(),
      description: description.trim(),
      time_limit_minutes: timeLimit,
      max_attempts: maxAttempts,
      pass_score_pct: passPct,
      shuffle_questions: shuffleQuestions,
      shuffle_options: shuffleOptions,
      is_randomized_pool: isRandomizedPool,
      ...(isRandomizedPool && questionsPerAttempt.trim()
        ? { questions_per_attempt: Number(questionsPerAttempt), max_question_overlap: maxOverlapPct / 100 }
        : {}),
      status: publishNow ? 'PUBLISHED' : 'DRAFT',
      ...(examOutcomeIds.length > 0 ? { outcome_ids: examOutcomeIds } : {}),
    };

    if (examSource === 'PAPER_SET') {
      if (!selectedPaperSetId) {
        toast({ tone: 'error', title: 'Vui lòng chọn Bộ đề kiểm tra Chính thức' });
        return;
      }
      bodyPayload.paper_set_id = selectedPaperSetId;
    } else if (examSource === 'BLUEPRINT') {
      if (!selectedBlueprintId) {
        toast({ tone: 'error', title: 'Vui lòng chọn Ma trận đề thi Chính thức' });
        return;
      }
      bodyPayload.blueprint_id = selectedBlueprintId;
    } else {
      const inlineQuestions: Array<Record<string, unknown>> = [];
      if (customPrompt.trim()) {
        if (customType === 'SHORT_ANSWER') {
          inlineQuestions.push({ question_type: 'SHORT_ANSWER', prompt: customPrompt.trim(), points: customPoints });
        } else if (customType === 'TRUE_FALSE') {
          inlineQuestions.push({
            question_type: 'TRUE_FALSE',
            prompt: customPrompt.trim(),
            points: customPoints,
            answer_key: { boolean_answer: tfCorrect === 'true' },
          });
        } else if (customType === 'FILL_BLANK') {
          inlineQuestions.push({
            question_type: 'FILL_BLANK',
            prompt: customPrompt.trim(),
            points: customPoints,
            accepted_text: blankAccepted.trim() || 'Đáp án đúng',
          });
        } else {
          inlineQuestions.push({
            question_type: 'SINGLE_CHOICE',
            prompt: customPrompt.trim(),
            points: customPoints,
            options: [
              { id: 'A', text: optA.trim() || 'Đáp án A', is_correct: correctOpt === 'A' },
              { id: 'B', text: optB.trim() || 'Đáp án B', is_correct: correctOpt === 'B' },
            ],
          });
        }
      }
      if (selectedBankIds.length === 0 && inlineQuestions.length === 0) {
        toast({ tone: 'error', title: 'Cần chọn ít nhất 1 câu hỏi từ ngân hàng hoặc tự nhập' });
        return;
      }
      bodyPayload.bank_question_ids = selectedBankIds;
      bodyPayload.questions = inlineQuestions;
    }

    setSaving(true);
    try {
      await masterApi.createClassExam(cls.id, bodyPayload);
      toast({ tone: 'success', title: 'Đã tạo bài kiểm tra cho lớp' });
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setSelectedPaperSetId('');
      setSelectedBlueprintId('');
      setSelectedBankIds([]);
      setCustomPrompt('');
      setExamOutcomeIds([]);
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được bài kiểm tra', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  const openGradeAttempt = (
    attempt: { id: string; teacher_feedback: string; item_grades: Record<string, { earned_points?: number } | unknown> },
    questions: Array<{ id: string; points: number }>
  ) => {
    const initial: Record<string, string> = {};
    questions.forEach((q) => {
      const g = attempt.item_grades?.[q.id] as { earned_points?: number } | undefined;
      initial[q.id] = g && typeof g.earned_points === 'number' ? String(g.earned_points) : '0';
    });
    setGradeScores(initial);
    setGradeFeedback(attempt.teacher_feedback || '');
    setGradingAttemptId(attempt.id);
  };

  const saveGrade = async () => {
    if (!gradingAttemptId) return;
    setGradingBusy(true);
    try {
      const item_scores: Record<string, number> = {};
      Object.entries(gradeScores).forEach(([qid, val]) => {
        item_scores[qid] = Math.max(0, Number(val) || 0);
      });
      await masterApi.gradeExamAttempt(gradingAttemptId, { item_scores, teacher_feedback: gradeFeedback.trim() });
      toast({ tone: 'success', title: 'Đã lưu điểm bài kiểm tra' });
      setGradingAttemptId(null);
      attemptsReq.reload();
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không chấm được bài', detail: errMsg(ex) });
    } finally {
      setGradingBusy(false);
    }
  };

  if (req.loading) return <Loading rows={4} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <Card
        title="Danh sách bài kiểm tra của lớp"
        actions={
          canManage && (
            <div className="t-actions">
              {cls.course?.id && (
                <Btn variant="secondary" small loading={syncingTemplates} onClick={handleSyncTemplates}>
                  Đồng bộ mẫu từ môn học
                </Btn>
              )}
              <Btn
                variant="primary"
                small
                disabled={isDraftClass}
                title={isDraftClass ? 'Chuyển lớp sang Đang học để tạo và mở bài kiểm tra' : undefined}
                onClick={() => setCreateOpen(true)}
               icon={<IconPlus size={14} />}>
                Tạo bài kiểm tra
              </Btn>
            </div>
          )
        }
      >
        {isDraftClass && (
          <div className="t-notice" style={{ marginBottom: 16 }}>
            Lớp đang ở trạng thái <strong>Nháp</strong> — chuyển lớp sang trạng thái <strong>Đang học</strong> để tạo và mở bài kiểm tra cho học viên.
          </div>
        )}
        {req.data.items.length === 0 ? (
          <EmptyState title="Lớp chưa có bài kiểm tra nào" text="Giảng viên có thể bốc câu hỏi từ Ngân hàng câu hỏi hoặc soạn câu hỏi mới cho lớp." />
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Tiêu đề</th>
                  <th className="t-num-col">Số câu</th>
                  <th className="t-num-col">Điểm</th>
                  <th className="t-num-col">Thời lượng (phút)</th>
                  <th className="t-num-col">Số lượt</th>
                  <th>Trạng thái</th>
                  <th className="t-num-col">Nộp / Chờ chấm</th>
                  <th className="t-actions-col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {req.data.items.map((ex: ClassExamItem) => (
                  <tr key={ex.id}>
                    <td>
                      <div className="trn-cell-stack">
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <strong>{ex.title}</strong>
                          {ex.source_template_id && <Tone tone="info">Kế thừa từ môn học</Tone>}
                          {ex.paper_set_code && <span className="t-code-plain tabular-nums">{ex.paper_set_code}</span>}
                        </div>
                        {ex.description && <span className="t-sub"><MathText text={ex.description} /></span>}
                      </div>
                    </td>
                    <td className="t-num-col tabular-nums">{ex.question_count}</td>
                    <td className="t-num-col tabular-nums">{fmtScore(ex.total_points)}</td>
                    <td className="t-num-col tabular-nums">{ex.time_limit_minutes}</td>
                    <td className="t-num-col tabular-nums">{ex.max_attempts}</td>
                    <td><Badge kind="examStatus" value={ex.status} /></td>
                    <td className="t-num-col tabular-nums">{ex.submitted_count} / {ex.pending_manual_count}</td>
                    <td className="t-actions-col">
                      <div className="t-course-row-actions">
                        <button
                          type="button"
                          className="t-icon-action"
                          onClick={() => setAttemptsExamId(ex.id)}
                          aria-label={`Xem bài làm (${ex.attempt_count}) của ${ex.title}`}
                          title={`Xem bài làm (${ex.attempt_count} lượt)`}
                        >
                          <IconEye size={15} />
                        </button>
                        {canManage && ex.status === 'DRAFT' && (
                          <button
                            type="button"
                            className="t-icon-action t-icon-action--primary"
                            disabled={isDraftClass}
                            title={isDraftClass ? 'Chuyển lớp sang Đang học để mở thi' : 'Cấu hình lịch & Mở thi'}
                            aria-label={`Cấu hình lịch & Mở thi ${ex.title}`}
                            onClick={() => openScheduleModal(ex)}
                          >
                            <IconCalendar size={15} />
                          </button>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            className="t-icon-action t-icon-action--danger"
                            onClick={() => setDeleteExamTarget(ex)}
                            aria-label={`Xóa bài kiểm tra ${ex.title}`}
                            title="Xóa bài kiểm tra"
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
      </Card>

      {createOpen && (
        <Modal
          title="Tạo bài kiểm tra lớp"
          onClose={() => setCreateOpen(false)}
          width={760}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setCreateOpen(false)} disabled={saving}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="create-exam-form" loading={saving}>Lưu bài kiểm tra</Btn>
            </>
          }
        >
          <form id="create-exam-form" className="t-form-grid" onSubmit={createExam}>
            <Field label="Tiêu đề bài kiểm tra" required wide>
              <input className="t-input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Kiểm tra giữa kỳ Chương 1-2" />
            </Field>
            <Field label="Thời gian làm bài (phút)" required>
              <input type="number" className="t-input tabular-nums" min={5} max={240} value={timeLimit} onChange={(e) => setTimeLimit(Number(e.target.value) || 30)} />
            </Field>
            <Field label="Số lượt thi tối đa">
              <input type="number" className="t-input tabular-nums" min={1} max={10} value={maxAttempts} onChange={(e) => setMaxAttempts(Number(e.target.value) || 1)} />
            </Field>
            <Field label="Điểm đạt (%)">
              <input type="number" className="t-input tabular-nums" min={0} max={100} value={passPct} onChange={(e) => setPassPct(Number(e.target.value) || 50)} />
            </Field>
            <Field label="Mô tả / Lưu ý" wide>
              <LatexInputControl
                as="textarea"
                rows={2}
                value={description}
                onChange={setDescription}
                placeholder="Hướng dẫn làm bài hoặc lưu ý cho học viên (hỗ trợ LaTeX $...$)…"
                ariaLabel="Mô tả hoặc lưu ý"
              />
            </Field>
            {cls.course?.id && (
              <div className="t-field--wide" style={{ gridColumn: '1 / -1' }}>
                <OutcomeMultiSelectField
                  courseId={cls.course.id}
                  selectedIds={examOutcomeIds}
                  onChange={setExamOutcomeIds}
                />
              </div>
            )}
            <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 32 }}>
                <input type="checkbox" checked={publishNow} onChange={(e) => setPublishNow(e.target.checked)} />
                Mở cho học viên làm bài ngay sau khi tạo
              </label>

              <div style={{ padding: 12, borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)', background: 'var(--bg-surface-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <strong className="t-small">Tùy chọn chống gian lận &amp; Sinh đề ngẫu nhiên (EduMate Pool)</strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input type="checkbox" checked={shuffleQuestions} onChange={(e) => setShuffleQuestions(e.target.checked)} />
                    <span className="t-small">Đảo thứ tự câu hỏi</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input type="checkbox" checked={shuffleOptions} onChange={(e) => setShuffleOptions(e.target.checked)} />
                    <span className="t-small">Đảo thứ tự đáp án A, B, C, D</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input type="checkbox" checked={isRandomizedPool} onChange={(e) => setIsRandomizedPool(e.target.checked)} />
                    <span className="t-small">Bốc ngẫu nhiên cho từng học viên (chống trùng đề)</span>
                  </label>
                </div>
                {isRandomizedPool && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span className="t-small">Số câu mỗi học viên</span>
                      <input
                        type="number"
                        className="t-input tabular-nums"
                        min={1}
                        max={200}
                        placeholder="VD: 10"
                        value={questionsPerAttempt}
                        onChange={(e) => setQuestionsPerAttempt(e.target.value)}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span className="t-small">Tỷ lệ trùng tối đa giữa 2 HV (%)</span>
                      <input
                        type="number"
                        className="t-input tabular-nums"
                        min={10}
                        max={100}
                        value={maxOverlapPct}
                        onChange={(e) => setMaxOverlapPct(Number(e.target.value) || 50)}
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>
            {cls.course?.id && (
              <div className="t-field t-field--wide">
                <span className="t-field__label">Nguồn đề kiểm tra</span>
                <div className="bento-segmented" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={examSource === 'PAPER_SET'}
                    className={`bento-seg-btn ${examSource === 'PAPER_SET' ? 'is-active' : ''}`}
                    style={{ minHeight: 34 }}
                    onClick={() => setExamSource('PAPER_SET')}
                  >
                    Bộ đề Chính thức
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={examSource === 'BLUEPRINT'}
                    className={`bento-seg-btn ${examSource === 'BLUEPRINT' ? 'is-active' : ''}`}
                    style={{ minHeight: 34 }}
                    onClick={() => setExamSource('BLUEPRINT')}
                  >
                    Sinh từ Ma trận đề
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={examSource === 'MANUAL_BANK'}
                    className={`bento-seg-btn ${examSource === 'MANUAL_BANK' ? 'is-active' : ''}`}
                    style={{ minHeight: 34 }}
                    onClick={() => setExamSource('MANUAL_BANK')}
                  >
                    Chọn câu hỏi / Tự nhập
                  </button>
                </div>
              </div>
            )}

            {cls.course?.id && examSource === 'PAPER_SET' && (
              <Field label="Chọn Bộ đề kiểm tra Chính thức (Kho khảo thí)" required wide>
                {paperSetsReq.loading ? (
                  <Loading rows={2} />
                ) : officialPaperSets.length === 0 ? (
                  <span className="t-sub">Môn học chưa có Bộ đề đạt trạng thái Chính thức trong Kho khảo thí.</span>
                ) : (
                  <UiSelect className="t-input" value={selectedPaperSetId} onChange={(e) => setSelectedPaperSetId(e.target.value)} required>
                    <option value="">— Chọn Bộ đề Chính thức —</option>
                    {officialPaperSets.map((ps) => (
                      <option key={ps.id} value={ps.id}>
                        {ps.code} - {ps.title} ({ps.total_questions} câu - {ps.total_points} điểm)
                      </option>
                    ))}
                  </UiSelect>
                )}
              </Field>
            )}

            {cls.course?.id && examSource === 'BLUEPRINT' && (
              <Field label="Chọn Ma trận đề thi Chính thức" required wide>
                {blueprintsReq.loading ? (
                  <Loading rows={2} />
                ) : officialBlueprints.length === 0 ? (
                  <span className="t-sub">Môn học chưa có Ma trận đề đạt trạng thái Chính thức trong Kho khảo thí.</span>
                ) : (
                  <UiSelect className="t-input" value={selectedBlueprintId} onChange={(e) => setSelectedBlueprintId(e.target.value)} required>
                    <option value="">— Chọn Ma trận đề Chính thức —</option>
                    {officialBlueprints.map((bp) => (
                      <option key={bp.id} value={bp.id}>
                        {bp.code} - {bp.title} ({bp.total_questions} câu - {bp.total_points} điểm)
                      </option>
                    ))}
                  </UiSelect>
                )}
              </Field>
            )}

            {cls.course?.id && examSource === 'MANUAL_BANK' && (
              <Field label={`Chọn câu hỏi từ Ngân hàng môn học (${selectedBankIds.length} đã chọn)`} wide>
                {bankReq.loading ? (
                  <Loading rows={2} />
                ) : (bankReq.data?.items || []).length === 0 ? (
                  <span className="t-sub">Ngân hàng môn học chưa có câu hỏi.</span>
                ) : (
                  <div style={{ maxHeight: 200, overflowY: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)', padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {(bankReq.data?.items || []).map((bq) => {
                      const checked = selectedBankIds.includes(bq.id);
                      return (
                        <label key={bq.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', fontSize: 13 }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedBankIds((prev) =>
                                e.target.checked ? [...prev, bq.id] : prev.filter((id) => id !== bq.id)
                              )
                            }
                          />
                          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                            <Badge kind="bankScope" value={bq.bank_scope || 'TEACHING_BANK'} />
                            {bq.workflow_status && <Badge kind="assetWorkflow" value={bq.workflow_status} />}
                            <strong>[{label('difficulty', bq.difficulty)}]</strong> <MathText text={bq.prompt} /> <em className="t-sub">({bq.points}đ · {bq.lesson_title || 'Kho môn học'})</em>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </Field>
            )}
            {examSource === 'MANUAL_BANK' && (
            <Field label="Hoặc thêm 1 câu hỏi trực tiếp vào đề (tùy chọn)" wide asDiv>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)' }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <UiSelect
                    className="t-input"
                    style={{ width: 220 }}
                    value={customType}
                    onChange={(e) => setCustomType(e.target.value as 'SHORT_ANSWER' | 'SINGLE_CHOICE' | 'TRUE_FALSE' | 'FILL_BLANK')}
                  >
                    <option value="SINGLE_CHOICE">Trắc nghiệm 1 đáp án (Tự chấm)</option>
                    <option value="TRUE_FALSE">Đúng / Sai (Tự chấm)</option>
                    <option value="FILL_BLANK">Điền đáp án ngắn (Tự chấm)</option>
                    <option value="SHORT_ANSWER">Tự luận ngắn (Giáo viên chấm)</option>
                  </UiSelect>
                  <input type="number" className="t-input tabular-nums" style={{ width: 110 }} min={1} max={100} value={customPoints} onChange={(e) => setCustomPoints(Number(e.target.value) || 1)} aria-label="Điểm câu hỏi" />
                </div>
                <LatexInputControl
                  as="textarea"
                  rows={2}
                  value={customPrompt}
                  onChange={setCustomPrompt}
                  placeholder="Nội dung câu hỏi… (dùng $...$ để chèn công thức LaTeX)"
                  ariaLabel="Nội dung câu hỏi tự nhập"
                />
                {customType === 'SINGLE_CHOICE' && (() => {
                  const examOpts: Array<{ label: string; value: string; set: (v: string) => void }> = [
                    { label: 'Đáp án A', value: optA, set: setOptA },
                    { label: 'Đáp án B', value: optB, set: setOptB },
                  ];
                  const safeIdx = Math.min(activeExamOptIdx, 1);
                  const activeTarget: LatexOptionTarget = {
                    label: examOpts[safeIdx].label,
                    value: examOpts[safeIdx].value,
                    inputEl: examOptRefs.current[safeIdx] || null,
                    onChange: examOpts[safeIdx].set,
                  };
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <input
                          ref={(el) => { examOptRefs.current[0] = el; }}
                          className="t-input"
                          value={optA}
                          onFocus={() => setActiveExamOptIdx(0)}
                          onChange={(e) => setOptA(e.target.value)}
                          placeholder="Đáp án A"
                        />
                        <input
                          ref={(el) => { examOptRefs.current[1] = el; }}
                          className="t-input"
                          value={optB}
                          onFocus={() => setActiveExamOptIdx(1)}
                          onChange={(e) => setOptB(e.target.value)}
                          placeholder="Đáp án B"
                        />
                        <UiSelect className="t-input" value={correctOpt} onChange={(e) => setCorrectOpt(e.target.value as 'A' | 'B')}>
                          <option value="A">Đáp án đúng: A</option>
                          <option value="B">Đáp án đúng: B</option>
                        </UiSelect>
                      </div>
                      <LatexOptionsAssistant
                        activeTarget={activeTarget}
                        previewItems={[
                          { label: 'A', value: optA },
                          { label: 'B', value: optB },
                        ]}
                      />
                    </div>
                  );
                })()}
                {customType === 'TRUE_FALSE' && (
                  <UiSelect className="t-input" value={tfCorrect} onChange={(e) => setTfCorrect(e.target.value as 'true' | 'false')}>
                    <option value="true">Đáp án đúng: Đúng</option>
                    <option value="false">Đáp án đúng: Sai</option>
                  </UiSelect>
                )}
                {customType === 'FILL_BLANK' && (
                  <LatexInputControl
                    as="input"
                    value={blankAccepted}
                    onChange={setBlankAccepted}
                    placeholder="Đáp án đúng (nhiều đáp án cách nhau bởi | )"
                    ariaLabel="Đáp án đúng điền khuyết"
                    toggleLabel="LaTeX cho đáp án"
                  />
                )}
              </div>
            </Field>
            )}
          </form>
        </Modal>
      )}

      {attemptsExamId && (
        <Modal
          title={attemptsReq.data ? `Bài làm: ${attemptsReq.data.exam.title}` : 'Danh sách lượt làm bài'}
          onClose={() => { setAttemptsExamId(null); setGradingAttemptId(null); }}
          width={840}
          footer={<Btn onClick={() => { setAttemptsExamId(null); setGradingAttemptId(null); }}>Đóng</Btn>}
        >
          {attemptsReq.loading && <Loading rows={3} />}
          {attemptsReq.error && <ErrorState error={attemptsReq.error} onRetry={attemptsReq.reload} />}
          {attemptsReq.data && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {attemptsReq.data.attempts.length === 0 ? (
                <EmptyState title="Chưa có học viên nào làm bài kiểm tra này" />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Học viên</th>
                        <th className="num">Lần</th>
                        <th>Trạng thái</th>
                        <th className="num">Tự động / Chấm tay</th>
                        <th className="num">Tổng điểm</th>
                        {canManage && <th className="t-actions-col">Thao tác</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {attemptsReq.data.attempts.map((a) => (
                        <tr key={a.id}>
                          <td><strong>{a.student_name}</strong><span className="t-sub tabular-nums">{a.student_code}</span></td>
                          <td className="num tabular-nums">#{a.attempt_number}</td>
                          <td><Badge kind="gradingStatus" value={a.grading_status} /></td>
                          <td className="num tabular-nums">{fmtScore(a.auto_score)} / {fmtScore(a.manual_score)}</td>
                          <td className="num tabular-nums"><strong>{fmtScore(a.total_score)} / {fmtScore(a.max_score)}</strong></td>
                          {canManage && (
                            <td className="t-actions-col">
                              <div className="t-course-row-actions">
                                {a.submitted_at ? (
                                  <button
                                    type="button"
                                    className="t-icon-action t-icon-action--primary"
                                    onClick={() => openGradeAttempt(a, attemptsReq.data!.questions)}
                                    aria-label={`Chấm điểm ${a.student_name}`}
                                    title="Chấm điểm lượt làm bài"
                                  >
                                    <IconEdit size={15} />
                                  </button>
                                ) : (
                                  <span className="t-sub">—</span>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {gradingAttemptId && (
                <div style={{ padding: 16, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <strong>Chấm điểm lượt làm #{gradingAttemptId.slice(-6)}</strong>
                  {(() => {
                    const att = attemptsReq.data.attempts.find((x) => x.id === gradingAttemptId);
                    return attemptsReq.data.questions.map((q, qi) => {
                      const rawAns = att?.answers?.[q.id] as Record<string, unknown> | undefined;
                      const readableStuAns =
                        typeof rawAns?.text === 'string' && rawAns.text.trim()
                          ? rawAns.text.trim()
                          : Array.isArray(rawAns?.selected_option_ids)
                            ? (rawAns.selected_option_ids as string[]).join(', ')
                            : typeof rawAns?.selected_option_id === 'string'
                              ? rawAns.selected_option_id
                              : typeof rawAns?.boolean_answer === 'boolean'
                                ? rawAns.boolean_answer ? 'Đúng' : 'Sai'
                                : JSON.stringify(rawAns ?? '');
                      return (
                      <div key={q.id} style={{ padding: 10, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                          <span style={{ fontSize: 13 }}><strong>Câu {qi + 1}:</strong> <MathText text={q.question?.prompt} /></span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <input
                              type="number"
                              step="0.5"
                              min={0}
                              max={q.points}
                              className="t-input tabular-nums"
                              style={{ width: 84 }}
                              value={gradeScores[q.id] ?? '0'}
                              onChange={(e) => setGradeScores((p) => ({ ...p, [q.id]: e.target.value }))}
                              aria-label={`Điểm câu ${qi + 1}`}
                            />
                            <span className="t-sub tabular-nums">/ {q.points}đ</span>
                          </div>
                        </div>
                        <div className="t-sub" style={{ marginTop: 6 }}>
                          Trả lời của học viên: <MathText text={readableStuAns} allowBareLatex />
                        </div>
                      </div>
                      );
                    });
                  })()}
                  <Field label="Nhận xét của giảng viên">
                    <input className="t-input" value={gradeFeedback} onChange={(e) => setGradeFeedback(e.target.value)} />
                  </Field>
                  <div className="t-actions">
                    <Btn variant="primary" small loading={gradingBusy} onClick={saveGrade}>Lưu kết quả chấm</Btn>
                    <Btn variant="ghost" small onClick={() => setGradingAttemptId(null)}>Đóng khung chấm</Btn>
                  </div>
                </div>
              )}
            </div>
          )}
        </Modal>
      )}
      {deleteExamTarget && (
        <ConfirmDialog
          title={`Xóa bài kiểm tra "${deleteExamTarget.title}"?`}
          message="Mọi lượt làm bài và điểm thành phần gắn với bài kiểm tra này trong lớp sẽ bị xóa."
          confirmLabel="Xóa bài kiểm tra"
          danger
          onCancel={() => setDeleteExamTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteExam(deleteExamTarget.id);
              setDeleteExamTarget(null);
              toast({ tone: 'success', title: 'Đã xóa bài kiểm tra' });
              req.reload();
            } catch (e) {
              toast({ tone: 'error', title: 'Không xóa được bài kiểm tra', detail: errMsg(e) });
            }
          }}
        />
      )}
      {scheduleExamTarget && (
        <Modal
          title={`Cấu hình lịch & Mở thi · ${scheduleExamTarget.title}`}
          onClose={() => setScheduleExamTarget(null)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setScheduleExamTarget(null)} disabled={schedBusy}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="schedule-exam-form" loading={schedBusy}>
                Lưu lịch &amp; Mở thi ngay
              </Btn>
            </>
          }
        >
          <form id="schedule-exam-form" className="t-form-grid" onSubmit={saveScheduleAndPublish}>
            <Field label="Thời điểm mở thi (tùy chọn)">
              <input type="datetime-local" className="t-input tabular-nums" value={schedOpenAt} onChange={(e) => setSchedOpenAt(e.target.value)} />
            </Field>
            <Field label="Thời điểm đóng thi (tùy chọn)">
              <input type="datetime-local" className="t-input tabular-nums" value={schedCloseAt} onChange={(e) => setSchedCloseAt(e.target.value)} />
            </Field>
            <Field label="Thời lượng (phút)">
              <input type="number" className="t-input tabular-nums" min={1} max={300} value={schedTimeLimit} onChange={(e) => setSchedTimeLimit(Number(e.target.value) || 30)} />
            </Field>
            <Field label="Số lượt thi tối đa">
              <input type="number" className="t-input tabular-nums" min={1} max={20} value={schedMaxAttempts} onChange={(e) => setSchedMaxAttempts(Number(e.target.value) || 1)} />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  );
};

type InlineQuestionDraft = {
  id: string;
  question_type: 'SINGLE_CHOICE' | 'TRUE_FALSE' | 'FILL_BLANK' | 'SHORT_ANSWER';
  prompt: string;
  points: number;
  optA: string;
  optB: string;
  optC: string;
  optD: string;
  correctOpt: 'A' | 'B' | 'C' | 'D';
  booleanCorrect: boolean;
  acceptedText: string;
};

const createEmptyInlineQuestion = (idx: number): InlineQuestionDraft => ({
  id: `iq_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
  question_type: 'SINGLE_CHOICE',
  prompt: '',
  points: 2,
  optA: '',
  optB: '',
  optC: '',
  optD: '',
  correctOpt: 'A',
  booleanCorrect: true,
  acceptedText: '',
});

const serializeInlineQuestion = (q: InlineQuestionDraft): Record<string, unknown> | null => {
  const prompt = q.prompt.trim();
  if (!prompt) return null;
  if (q.question_type === 'SINGLE_CHOICE') {
    const rawOpts = [
      { key: 'A', id: 'opt_a', text: q.optA.trim() },
      { key: 'B', id: 'opt_b', text: q.optB.trim() },
      { key: 'C', id: 'opt_c', text: q.optC.trim() },
      { key: 'D', id: 'opt_d', text: q.optD.trim() },
    ].filter((o) => o.text.length > 0);
    const options = (rawOpts.length >= 2
      ? rawOpts
      : [
          { key: 'A', id: 'opt_a', text: q.optA.trim() || 'Phương án A' },
          { key: 'B', id: 'opt_b', text: q.optB.trim() || 'Phương án B' },
        ]).map((o) => ({ id: o.id, text: o.text, is_correct: o.key === q.correctOpt }));
    if (!options.some((o) => o.is_correct) && options[0]) options[0].is_correct = true;
    return {
      kind: 'INLINE_QUESTION',
      id: q.id,
      question_type: 'SINGLE_CHOICE',
      prompt,
      points: Number(q.points) || 1,
      options,
    };
  }
  if (q.question_type === 'TRUE_FALSE') {
    return {
      kind: 'INLINE_QUESTION',
      id: q.id,
      question_type: 'TRUE_FALSE',
      prompt,
      points: Number(q.points) || 1,
      answer_key: { boolean_answer: q.booleanCorrect },
    };
  }
  if (q.question_type === 'FILL_BLANK') {
    return {
      kind: 'INLINE_QUESTION',
      id: q.id,
      question_type: 'FILL_BLANK',
      prompt,
      points: Number(q.points) || 1,
      accepted_text: q.acceptedText.trim() || 'Đáp án đúng',
    };
  }
  return {
    kind: 'INLINE_QUESTION',
    id: q.id,
    question_type: 'SHORT_ANSWER',
    prompt,
    points: Number(q.points) || 1,
    answer_key: { manual_review: true },
  };
};

export const ClassAssignmentsTab: React.FC<{ cls: ClassDetail; onOpenEditClass: () => void }> = ({ cls, onOpenEditClass }) => {
  const toast = useToast();
  const req = useAsync(() => masterApi.listClassAssignments(cls.id), [cls.id]);
  const [createOpen, setCreateOpen] = useState(false);
  const [subsAssignmentId, setSubsAssignmentId] = useState<string | null>(null);
  const [deleteAssignTarget, setDeleteAssignTarget] = useState<ClassAssignmentItem | null>(null);
  const [bankItemId, setBankItemId] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [subType, setSubType] = useState<AssignmentSubmissionType>('ONLINE_DIRECT');
  const [maxScore, setMaxScore] = useState(10);
  const [maxScoreTouched, setMaxScoreTouched] = useState(false);
  const [selectedQuestions, setSelectedQuestions] = useState<BankQuestionAttachment[]>([]);
  const [inlineQuestions, setInlineQuestions] = useState<InlineQuestionDraft[]>([]);
  const [activeInlineOptKey, setActiveInlineOptKey] = useState<Record<string, 'optA' | 'optB' | 'optC' | 'optD'>>({});
  const inlineOptRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [openAt, setOpenAt] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [publishNow, setPublishNow] = useState(true);
  const [rubric, setRubric] = useState<RubricItem[]>([]);
  const [assignOutcomeIds, setAssignOutcomeIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [syncingTemplates, setSyncingTemplates] = useState(false);
  const [publishAssignTarget, setPublishAssignTarget] = useState<ClassAssignmentItem | null>(null);
  const [assignOpenAt, setAssignOpenAt] = useState('');
  const [assignDueAt, setAssignDueAt] = useState('');
  const [assignMaxAttempts, setAssignMaxAttempts] = useState(3);
  const [assignAllowResubmit, setAssignAllowResubmit] = useState(true);
  const [assignBusy, setAssignBusy] = useState(false);

  const toDatetimeLocal = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const handleSyncAssignments = async () => {
    setSyncingTemplates(true);
    try {
      const r = await masterApi.syncClassTemplates(cls.id);
      toast({
        tone: 'success',
        title: 'Đã đồng bộ mẫu từ môn học',
        detail: `Kế thừa mới: ${r.assignments_inherited} bài tập, ${r.exams_inherited} bài kiểm tra (trạng thái Bản nháp).`,
      });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không đồng bộ được mẫu', detail: errMsg(ex) });
    } finally {
      setSyncingTemplates(false);
    }
  };

  const openPublishAssignModal = (a: ClassAssignmentItem) => {
    setPublishAssignTarget(a);
    setAssignOpenAt(toDateTimeLocal(a.open_at));
    setAssignDueAt(toDateTimeLocal(a.due_at));
    setAssignMaxAttempts(a.max_attempts || 3);
    setAssignAllowResubmit(a.allow_resubmit !== false);
  };

  const saveAndPublishAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publishAssignTarget) return;
    if (assignOpenAt && assignDueAt && new Date(assignDueAt).getTime() <= new Date(assignOpenAt).getTime()) {
      toast({ tone: 'error', title: 'Lịch làm bài không hợp lệ', detail: 'Hạn nộp bài phải sau thời gian bắt đầu làm bài.' });
      return;
    }
    setAssignBusy(true);
    const isOpening = publishAssignTarget.status === 'DRAFT';
    try {
      await masterApi.updateClassAssignment(publishAssignTarget.id, {
        open_at: fromDateTimeLocal(assignOpenAt),
        due_at: fromDateTimeLocal(assignDueAt),
        max_attempts: Number(assignMaxAttempts) || publishAssignTarget.max_attempts || 3,
        allow_resubmit: assignAllowResubmit,
        status: isOpening ? 'PUBLISHED' : publishAssignTarget.status,
      });
      toast({
        tone: 'success',
        title: isOpening ? 'Đã lưu lịch và giao bài tập cho học viên' : 'Đã cập nhật lịch làm bài tập',
      });
      setPublishAssignTarget(null);
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không lưu được cấu hình lịch bài tập', detail: errMsg(ex) });
    } finally {
      setAssignBusy(false);
    }
  };

  const bankReq = useAsync(
    () => (createOpen && cls.course?.id ? masterApi.listAssignmentBank({ course_id: cls.course.id, page_size: 100 }) : Promise.resolve(null)),
    [createOpen, cls.course?.id]
  );
  const subsReq = useAsync(
    () => (subsAssignmentId ? masterApi.listAssignmentSubmissions(subsAssignmentId) : Promise.resolve(null)),
    [subsAssignmentId]
  );

  const [gradingSubId, setGradingSubId] = useState<string | null>(null);
  const [scoreVal, setScoreVal] = useState('8');
  const [fbVal, setFbVal] = useState('');
  const [rubricScores, setRubricScores] = useState<RubricScoreItem[]>([]);
  const [gradingBusy, setGradingBusy] = useState(false);

  const canManage = cls.capabilities.can_manage_class;
  const isDraftClass = cls.status === 'DRAFT';

  const syncQuestionPoints = (bankQs: BankQuestionAttachment[], inlineQs: InlineQuestionDraft[]) => {
    if (maxScoreTouched) return;
    const sumBank = bankQs.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
    const sumInline = inlineQs
      .filter((q) => q.prompt.trim().length > 0)
      .reduce((sum, q) => sum + (Number(q.points) || 0), 0);
    const total = sumBank + sumInline;
    if (total > 0) setMaxScore(total);
  };

  const handleQuestionsChange = (next: BankQuestionAttachment[]) => {
    setSelectedQuestions(next);
    syncQuestionPoints(next, inlineQuestions);
  };

  const handleInsertPrompt = (text: string, totalPoints: number) => {
    setInstructions((prev) => (prev.trim() ? `${prev.trim()}\n\n${text}` : text));
    if (!maxScoreTouched && totalPoints > 0) setMaxScore(totalPoints);
  };

  const openCreateModal = () => {
    setBankItemId('');
    setTitle('');
    setInstructions('');
    setSubType('ONLINE_DIRECT');
    setMaxScore(10);
    setMaxScoreTouched(false);
    setSelectedQuestions([]);
    setInlineQuestions([]);
    setOpenAt('');
    setDueAt('');
    setPublishNow(true);
    setRubric([]);
    setAssignOutcomeIds([]);
    setCreateOpen(true);
  };

  const createAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    const serializedInline = inlineQuestions
      .map(serializeInlineQuestion)
      .filter((x): x is Record<string, unknown> => x !== null);
    const mergedQuestionCount = selectedQuestions.length + serializedInline.length;
    const baseInstructions = mergeInstructionsWithQuestions(instructions, selectedQuestions);
    const finalInstructions =
      baseInstructions.trim() ||
      (mergedQuestionCount > 0
        ? `Hoàn thành ${mergedQuestionCount} câu hỏi thực hành trực tiếp bên dưới và bấm Nộp bài để xem kết quả.`
        : '');

    if (!title.trim()) {
      toast({ tone: 'error', title: 'Vui lòng nhập tên bài tập' });
      return;
    }
    if (!finalInstructions) {
      toast({ tone: 'error', title: 'Vui lòng nhập hướng dẫn làm bài hoặc thêm ít nhất 1 câu hỏi' });
      return;
    }
    if (openAt && dueAt && new Date(dueAt).getTime() <= new Date(openAt).getTime()) {
      toast({ tone: 'error', title: 'Lịch làm bài không hợp lệ', detail: 'Hạn nộp bài phải sau thời gian bắt đầu làm bài.' });
      return;
    }

    setSaving(true);
    try {
      const validRubric = rubric.filter((r) => r.criterion.trim().length > 0);
      const allAttachments: Array<Record<string, unknown>> = [
        ...(selectedQuestions as unknown as Array<Record<string, unknown>>),
        ...serializedInline,
      ];
      await masterApi.createClassAssignment(cls.id, {
        assignment_bank_item_id: bankItemId || undefined,
        title: title.trim(),
        instructions: finalInstructions,
        submission_type: subType,
        max_score: maxScore,
        open_at: fromDateTimeLocal(openAt) ?? undefined,
        due_at: fromDateTimeLocal(dueAt) ?? undefined,
        status: publishNow ? 'PUBLISHED' : 'DRAFT',
        rubric: validRubric.length > 0 ? validRubric : undefined,
        attachments: allAttachments.length > 0 ? allAttachments : undefined,
        ...(assignOutcomeIds.length > 0 ? { outcome_ids: assignOutcomeIds } : {}),
      });
      toast({ tone: 'success', title: 'Đã giao bài tập mới cho lớp' });
      setCreateOpen(false);
      setBankItemId('');
      setTitle('');
      setInstructions('');
      setRubric([]);
      setAssignOutcomeIds([]);
      setSelectedQuestions([]);
      setInlineQuestions([]);
      setMaxScoreTouched(false);
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được bài tập', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  const gradeSubmission = async (status: 'GRADED' | 'RETURNED') => {
    if (!gradingSubId) return;
    setGradingBusy(true);
    try {
      await masterApi.gradeAssignmentSubmission(gradingSubId, {
        status,
        score: status === 'GRADED' ? Number(scoreVal) || 0 : undefined,
        teacher_feedback: fbVal.trim(),
        rubric_scores: rubricScores.length > 0 ? rubricScores : undefined,
      });
      toast({ tone: 'success', title: status === 'GRADED' ? 'Đã chấm điểm bài nộp' : 'Đã trả lại bài yêu cầu sửa' });
      setGradingSubId(null);
      setRubricScores([]);
      subsReq.reload();
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không cập nhật được điểm bài tập', detail: errMsg(ex) });
    } finally {
      setGradingBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <Card
        title="Bài tập thực hành của lớp"
        actions={
          canManage && (
            <div className="t-actions">
              {cls.course?.id && (
                <Btn variant="secondary" small loading={syncingTemplates} onClick={handleSyncAssignments}>
                  Đồng bộ mẫu từ môn học
                </Btn>
              )}
              <Btn
                variant="primary"
                small
                disabled={isDraftClass}
                title={isDraftClass ? 'Chuyển lớp sang Đang học để giao bài tập' : undefined}
                onClick={openCreateModal}
               icon={<IconPlus size={14} />}>
                Giao bài tập lớp
              </Btn>
            </div>
          )
        }
      >
        {isDraftClass && (
          <div className="t-notice" style={{ marginBottom: 16 }}>
            Lớp đang ở trạng thái <strong>Nháp</strong> — chuyển lớp sang trạng thái <strong>Đang học</strong> để giao bài tập cho học viên.
          </div>
        )}
        {req.loading && <Loading rows={3} />}
        {req.error && <ErrorState error={req.error} onRetry={req.reload} />}
        {req.data && (
          req.data.items.length === 0 ? (
            <EmptyState title="Lớp chưa có bài tập thực hành nào" text="Bạn có thể giao bài tập lấy mẫu từ Ngân hàng bài tập hoặc tự nhập mới." />
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Bài tập</th>
                    <th>Hình thức</th>
                    <th className="num">Điểm tối đa</th>
                    <th>Lịch làm bài</th>
                    <th>Trạng thái</th>
                    <th className="num">Đã nộp / Chờ chấm</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {req.data.items.map((a: ClassAssignmentItem) => (
                    <tr key={a.id}>
                      <td>
                        <strong>{a.title}</strong>
                        <span className="t-sub">{a.instructions.slice(0, 80)}</span>
                      </td>
                      <td>
                        <Badge kind="submissionType" value={a.submission_type} />
                        {Number(a.question_count || 0) > 0 && (
                          <span className="t-sub tabular-nums" style={{ display: 'block', marginTop: 4 }}>
                            {a.question_count} câu hỏi trực tuyến
                          </span>
                        )}
                      </td>
                      <td className="num tabular-nums">{fmtScore(a.max_score)}</td>
                      <td className="t-date-col">
                        <div className="trn-cell-stack">
                          {a.open_at ? (
                            <div>
                              <span className="t-muted">Bắt đầu: </span>
                              {fmtDateTime(a.open_at)}
                            </div>
                          ) : (
                            <div className="t-muted">Chưa đặt ngày mở</div>
                          )}
                          <div>
                            <span className="t-muted">Hạn nộp: </span>
                            {a.due_at ? fmtDateTime(a.due_at) : '—'}
                          </div>
                        </div>
                      </td>
                      <td><Badge kind="examStatus" value={a.status} /></td>
                      <td className="num tabular-nums">{a.submissions_total} / {a.pending_grade_count}</td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <button
                            type="button"
                            className="t-icon-action"
                            onClick={() => setSubsAssignmentId(a.id)}
                            aria-label={`Xem bài nộp ${a.title}`}
                            title="Xem bài nộp"
                          >
                            <IconEye size={15} />
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              className={a.status === 'DRAFT' ? 't-icon-action t-icon-action--primary' : 't-icon-action'}
                              disabled={isDraftClass}
                              title={
                                isDraftClass
                                  ? 'Chuyển lớp sang Đang học để cấu hình lịch làm bài tập'
                                  : a.status === 'DRAFT'
                                    ? 'Cấu hình lịch & Giao bài'
                                    : 'Cấu hình lịch'
                              }
                              aria-label={`Cấu hình lịch bài tập ${a.title}`}
                              onClick={() => openPublishAssignModal(a)}
                            >
                              <IconCalendar size={15} />
                            </button>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              onClick={() => setDeleteAssignTarget(a)}
                              aria-label={`Xóa bài tập ${a.title}`}
                              title="Xóa bài tập"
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
          )
        )}
      </Card>

      <CourseContentSection cls={cls} onOpenEditClass={onOpenEditClass} mode="assignments" />

      {createOpen && (
        <Modal
          title="Giao bài tập thực hành mới"
          onClose={() => setCreateOpen(false)}
          width={760}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setCreateOpen(false)} disabled={saving}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="create-class-assignment" loading={saving}>Giao bài</Btn>
            </>
          }
        >
          <form id="create-class-assignment" className="t-form-grid" onSubmit={createAssignment}>
            <Field label="Tên bài tập" required wide>
              <input
                className="t-input"
                autoFocus
                required
                placeholder="VD: Bài tập thực hành rút gọn phân số"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            {cls.course?.id && (
              <Field label="Nạp nhanh từ Ngân hàng bài tập (tùy chọn)" wide>
                <UiSelect
                  className="t-input"
                  disabled={bankReq.loading}
                  value={bankItemId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setBankItemId(id);
                    const picked = (bankReq.data?.items || []).find((it) => it.id === id);
                    if (picked) {
                      setTitle(picked.title);
                      setInstructions(picked.instructions);
                      setSubType(picked.submission_type);
                      setMaxScore(picked.max_score);
                      setDueAt(toDateTimeLocal(picked.due_at));
                      setSelectedQuestions(extractBankQuestionAttachments(picked.attachments));
                      setInlineQuestions([]);
                      setRubric(Array.isArray(picked.rubric) ? (picked.rubric as unknown as RubricItem[]) : []);
                      setAssignOutcomeIds(Array.isArray(picked.outcome_ids) ? picked.outcome_ids : []);
                      setMaxScoreTouched(false);
                    }
                  }}
                >
                  <option value="">
                    {bankReq.loading
                      ? 'Đang tải danh sách bài tập mẫu...'
                      : (bankReq.data?.items || []).length === 0
                        ? '-- Nhập mới hoàn toàn (Ngân hàng chưa có mẫu) --'
                        : '-- Nhập mới hoàn toàn --'}
                  </option>
                  {(bankReq.data?.items || []).map((it) => (
                    <option key={it.id} value={it.id}>{it.title} ({it.max_score}đ)</option>
                  ))}
                </UiSelect>
              </Field>
            )}
            <Field
              label="Hình thức làm & nộp bài"
              hint={
                subType === 'ONLINE_DIRECT'
                  ? 'Học viên làm trực tiếp trên phần mềm (trắc nghiệm/tự luận), nộp và xem kết quả ngay.'
                  : subType === 'MIXED'
                    ? 'Học viên có thể trả lời trực tiếp câu hỏi/văn bản hoặc nộp kèm link, tệp.'
                    : undefined
              }
            >
              <UiSelect className="t-input" value={subType} onChange={(e) => setSubType(e.target.value as AssignmentSubmissionType)}>
                <option value="ONLINE_DIRECT">Làm trực tiếp trên phần mềm (Chấm & xem kết quả ngay)</option>
                <option value="MIXED">Tổng hợp (Làm trực tiếp + Link / Tệp)</option>
                <option value="TEXT">Văn bản trực tiếp</option>
                <option value="LINK">Liên kết (Link)</option>
                <option value="FILE">Tệp đính kèm</option>
              </UiSelect>
            </Field>
            <Field label="Thang điểm tối đa">
              <input
                type="number"
                className="t-input tabular-nums"
                min={1}
                max={1000}
                value={maxScore}
                onChange={(e) => {
                  setMaxScoreTouched(true);
                  setMaxScore(Number(e.target.value) || 10);
                }}
              />
            </Field>
            <Field label="Ngày bắt đầu làm bài" hint="Bắt buộc đặt ngày mở để sinh viên thấy bài tập. Nếu để trống, bài tập sẽ bị ẩn với sinh viên.">
              <input type="datetime-local" className="t-input tabular-nums" value={openAt} onChange={(e) => setOpenAt(e.target.value)} />
            </Field>
            <Field label="Hạn nộp (tùy chọn)" hint="Để trống nếu không giới hạn thời gian nộp bài.">
              <input type="datetime-local" className="t-input tabular-nums" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
            </Field>
            <BankQuestionPicker
              courseId={cls.course?.id}
              selected={selectedQuestions}
              onChange={handleQuestionsChange}
              onInsertPrompt={handleInsertPrompt}
            />
            {cls.course?.id && (
              <div className="t-field--wide" style={{ gridColumn: '1 / -1' }}>
                <OutcomeMultiSelectField
                  courseId={cls.course.id}
                  selectedIds={assignOutcomeIds}
                  onChange={setAssignOutcomeIds}
                />
              </div>
            )}
            <div
              className="t-field t-field--wide"
              style={{
                padding: 12,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-surface-subtle)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <span className="t-field__label">Soạn nhanh câu hỏi làm trực tiếp trên phần mềm (tùy chọn)</span>
                  <div className="t-sub">Tạo nhanh câu trắc nghiệm, Đúng/Sai hoặc điền khuyết để hệ thống chấm tự động ngay khi học viên nộp.</div>
                </div>
                <Btn
                  small
                  onClick={() => {
                    setInlineQuestions((prev) => {
                      const next = [...prev, createEmptyInlineQuestion(prev.length + 1)];
                      syncQuestionPoints(selectedQuestions, next);
                      return next;
                    });
                  }}
                 icon={<IconPlus size={14} />}>
                  Thêm câu hỏi trực tiếp
                </Btn>
              </div>
              {inlineQuestions.map((iq, idx) => (
                <div
                  key={iq.id}
                  style={{
                    padding: 12,
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong className="t-small tabular-nums">Câu {idx + 1}</strong>
                    <UiSelect
                      className="t-input"
                      style={{ flex: '1 1 180px' }}
                      aria-label={`Loại câu hỏi ${idx + 1}`}
                      value={iq.question_type}
                      onChange={(e) => {
                        const qType = e.target.value as InlineQuestionDraft['question_type'];
                        setInlineQuestions((prev) => prev.map((x, i) => (i === idx ? { ...x, question_type: qType } : x)));
                      }}
                    >
                      <option value="SINGLE_CHOICE">Trắc nghiệm 1 đáp án (Tự chấm)</option>
                      <option value="TRUE_FALSE">Đúng / Sai (Tự chấm)</option>
                      <option value="FILL_BLANK">Điền đáp án ngắn (Tự chấm)</option>
                      <option value="SHORT_ANSWER">Tự luận trực tiếp (GV chấm)</option>
                    </UiSelect>
                    <input
                      type="number"
                      min={0.5}
                      max={100}
                      step="0.5"
                      className="t-input tabular-nums"
                      style={{ width: 92 }}
                      aria-label={`Điểm câu hỏi ${idx + 1}`}
                      value={iq.points}
                      onChange={(e) => {
                        const pts = Math.max(0.5, Number(e.target.value) || 1);
                        setInlineQuestions((prev) => {
                          const next = prev.map((x, i) => (i === idx ? { ...x, points: pts } : x));
                          syncQuestionPoints(selectedQuestions, next);
                          return next;
                        });
                      }}
                    />
                    <Btn
                      small
                      variant="ghost"
                      onClick={() => {
                        setInlineQuestions((prev) => {
                          const next = prev.filter((_, i) => i !== idx);
                          syncQuestionPoints(selectedQuestions, next);
                          return next;
                        });
                      }}
                    >
                      Xóa
                    </Btn>
                  </div>
                  <LatexInputControl
                    as="input"
                    placeholder={`Nội dung câu hỏi ${idx + 1}… (dùng $...$ cho công thức LaTeX)`}
                    ariaLabel={`Nội dung câu hỏi ${idx + 1}`}
                    value={iq.prompt}
                    onChange={(val) => {
                      setInlineQuestions((prev) => {
                        const next = prev.map((x, i) => (i === idx ? { ...x, prompt: val } : x));
                        syncQuestionPoints(selectedQuestions, next);
                        return next;
                      });
                    }}
                    toggleLabel="LaTeX"
                  />
                  {iq.question_type === 'SINGLE_CHOICE' && (() => {
                    const optKeys: Array<{ key: 'optA' | 'optB' | 'optC' | 'optD'; label: string; placeholder: string }> = [
                      { key: 'optA', label: 'Đáp án A', placeholder: 'Đáp án A' },
                      { key: 'optB', label: 'Đáp án B', placeholder: 'Đáp án B' },
                      { key: 'optC', label: 'Đáp án C', placeholder: 'Đáp án C (tùy chọn)' },
                      { key: 'optD', label: 'Đáp án D', placeholder: 'Đáp án D (tùy chọn)' },
                    ];
                    const activeKey = activeInlineOptKey[iq.id] || 'optA';
                    const activeMeta = optKeys.find((o) => o.key === activeKey) || optKeys[0];
                    const activeTarget: LatexOptionTarget = {
                      label: activeMeta.label,
                      value: iq[activeMeta.key],
                      inputEl: inlineOptRefs.current[`${iq.id}_${activeMeta.key}`] || null,
                      onChange: (val) =>
                        setInlineQuestions((prev) => prev.map((x, i) => (i === idx ? { ...x, [activeMeta.key]: val } : x))),
                    };
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                          {optKeys.map((o) => (
                            <input
                              key={o.key}
                              ref={(el) => {
                                inlineOptRefs.current[`${iq.id}_${o.key}`] = el;
                              }}
                              className="t-input"
                              placeholder={o.placeholder}
                              value={iq[o.key]}
                              onFocus={() => setActiveInlineOptKey((prev) => ({ ...prev, [iq.id]: o.key }))}
                              onChange={(e) =>
                                setInlineQuestions((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, [o.key]: e.target.value } : x))
                                )
                              }
                            />
                          ))}
                          <UiSelect
                            className="t-input"
                            aria-label={`Đáp án đúng câu ${idx + 1}`}
                            value={iq.correctOpt}
                            onChange={(e) => setInlineQuestions((prev) => prev.map((x, i) => (i === idx ? { ...x, correctOpt: e.target.value as 'A' | 'B' | 'C' | 'D' } : x)))}
                          >
                            <option value="A">Đáp án đúng: A</option>
                            <option value="B">Đáp án đúng: B</option>
                            <option value="C">Đáp án đúng: C</option>
                            <option value="D">Đáp án đúng: D</option>
                          </UiSelect>
                        </div>
                        <LatexOptionsAssistant
                          activeTarget={activeTarget}
                          previewItems={optKeys.map((o) => ({ label: o.label.replace('Đáp án ', ''), value: iq[o.key] }))}
                        />
                      </div>
                    );
                  })()}
                  {iq.question_type === 'TRUE_FALSE' && (
                    <UiSelect
                      className="t-input"
                      aria-label={`Đáp án Đúng/Sai câu ${idx + 1}`}
                      value={iq.booleanCorrect ? 'true' : 'false'}
                      onChange={(e) => setInlineQuestions((prev) => prev.map((x, i) => (i === idx ? { ...x, booleanCorrect: e.target.value === 'true' } : x)))}
                    >
                      <option value="true">Đáp án đúng: Đúng</option>
                      <option value="false">Đáp án đúng: Sai</option>
                    </UiSelect>
                  )}
                  {iq.question_type === 'FILL_BLANK' && (
                    <LatexInputControl
                      as="input"
                      placeholder="Đáp án đúng (nhiều đáp án cách nhau bởi dấu | )"
                      ariaLabel={`Đáp án đúng câu ${idx + 1}`}
                      value={iq.acceptedText}
                      onChange={(val) => setInlineQuestions((prev) => prev.map((x, i) => (i === idx ? { ...x, acceptedText: val } : x)))}
                      toggleLabel="LaTeX cho đáp án"
                    />
                  )}
                </div>
              ))}
            </div>
            <Field label="Hướng dẫn làm bài" wide>
              <LatexInputControl
                as="textarea"
                rows={4}
                placeholder={
                  selectedQuestions.length > 0 || inlineQuestions.length > 0
                    ? 'Nhập thêm ghi chú cho học viên (câu hỏi đã chọn sẽ được đính kèm để làm trực tiếp trên phần mềm; hỗ trợ $...$ cho công thức LaTeX)…'
                    : 'Nhập yêu cầu và hướng dẫn làm bài cho học viên (hỗ trợ $...$ cho công thức LaTeX)…'
                }
                value={instructions}
                onChange={setInstructions}
                ariaLabel="Hướng dẫn làm bài"
              />
            </Field>
            <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong className="t-small">Tiêu chí chấm điểm (Rubric — tùy chọn)</strong>
                <Btn
                  small
                  onClick={() =>
                    setRubric((prev) => [
                      ...prev,
                      { id: `crit_${prev.length + 1}`, criterion: '', description: '', max_points: 2.5 },
                    ])
                  }
                 icon={<IconPlus size={14} />}>
                  Thêm tiêu chí
                </Btn>
              </div>
              {rubric.map((rb, ri) => (
                <div key={rb.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    className="t-input"
                    style={{ flex: '2 1 200px' }}
                    placeholder={`Tiêu chí ${ri + 1} (VD: Phân tích yêu cầu)`}
                    value={rb.criterion}
                    onChange={(e) =>
                      setRubric((prev) => prev.map((x, i) => (i === ri ? { ...x, criterion: e.target.value } : x)))
                    }
                  />
                  <input
                    type="number"
                    step="0.5"
                    min={0.5}
                    max={1000}
                    className="t-input tabular-nums"
                    style={{ width: 96 }}
                    aria-label={`Điểm tối đa tiêu chí ${ri + 1}`}
                    value={rb.max_points}
                    onChange={(e) =>
                      setRubric((prev) => prev.map((x, i) => (i === ri ? { ...x, max_points: Number(e.target.value) || 1 } : x)))
                    }
                  />
                  <Btn small variant="ghost" onClick={() => setRubric((prev) => prev.filter((_, i) => i !== ri))}>Xóa</Btn>
                </div>
              ))}
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 32 }}>
                <input type="checkbox" checked={publishNow} onChange={(e) => setPublishNow(e.target.checked)} />
                Hiển thị cho học viên ngay
              </label>
            </div>
          </form>
        </Modal>
      )}

      {subsAssignmentId && (
        <Modal
          title={subsReq.data ? `Bài nộp: ${subsReq.data.assignment.title}` : 'Danh sách nộp bài'}
          onClose={() => { setSubsAssignmentId(null); setGradingSubId(null); setRubricScores([]); }}
          width={860}
          footer={<Btn onClick={() => { setSubsAssignmentId(null); setGradingSubId(null); setRubricScores([]); }}>Đóng</Btn>}
        >
          {subsReq.loading && <Loading rows={3} />}
          {subsReq.error && <ErrorState error={subsReq.error} onRetry={subsReq.reload} />}
          {subsReq.data && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Học viên</th>
                      <th>Trạng thái mới nhất</th>
                      <th className="num">Điểm</th>
                      <th>Nội dung / Liên kết / Tệp</th>
                      {canManage && <th className="t-actions-col">Thao tác</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {subsReq.data.roster_status.map((r) => {
                      const sub = r.latest_submission;
                      return (
                        <tr key={r.student_id}>
                          <td><strong>{r.student_name}</strong><span className="t-sub tabular-nums">{r.student_code}</span></td>
                          <td><Badge kind="gradingStatus" value={r.latest_status || 'DRAFT'} /></td>
                          <td className="num tabular-nums">{sub && sub.score !== null ? `${fmtScore(sub.score)}/${fmtScore(subsReq.data!.assignment.max_score)}` : '—'}</td>
                          <td style={{ maxWidth: 320 }}>
                            {sub ? (
                              <div style={{ fontSize: 13 }}>
                                {sub.auto_score !== null && sub.auto_score !== undefined && (
                                  <div className="t-small tabular-nums" style={{ marginBottom: 4 }}>
                                    <Tone tone="info">Tự động chấm: {sub.auto_score}/{subsReq.data!.assignment.max_score}đ</Tone>
                                  </div>
                                )}
                                {Array.isArray(sub.item_grades) && sub.item_grades.length > 0 && (
                                  <div className="t-small t-muted tabular-nums" style={{ marginBottom: 4 }}>
                                    Đúng {sub.item_grades.filter((g) => g.is_correct && g.grading_status === 'GRADED').length}/{sub.item_grades.length} câu hỏi trực tuyến
                                  </div>
                                )}
                                {sub.submission_text && <div><MathText text={sub.submission_text.slice(0, 140)} /></div>}
                                {sub.submission_link ? ` · ${sub.submission_link}` : ''}
                                {Array.isArray(sub.attachments) && sub.attachments.length > 0 && (
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                                    {sub.attachments.map((att, ai) => (
                                      <a key={ai} href={att.url} target="_blank" rel="noopener noreferrer" className="t-row-link">
                                        {att.file_name || att.name || att.title || 'Tệp đính kèm'}
                                      </a>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="t-sub">Chưa nộp</span>
                            )}
                          </td>
                          {canManage && (
                            <td className="t-actions-col">
                              <div className="t-course-row-actions">
                                {sub && sub.status !== 'DRAFT' ? (
                                  <button
                                    type="button"
                                    className="t-icon-action t-icon-action--primary"
                                    onClick={() => {
                                      setGradingSubId(sub.id);
                                      setScoreVal(sub.score !== null ? String(sub.score) : String(subsReq.data!.assignment.max_score));
                                      setFbVal(sub.teacher_feedback || '');
                                      const assignRubric = subsReq.data!.assignment.rubric || [];
                                      if (Array.isArray(sub.rubric_scores) && sub.rubric_scores.length > 0) {
                                        setRubricScores(sub.rubric_scores);
                                      } else if (assignRubric.length > 0) {
                                        setRubricScores(
                                          assignRubric.map((rb) => ({
                                            criterion_id: rb.id,
                                            criterion: rb.criterion,
                                            max_points: rb.max_points,
                                            points: rb.max_points,
                                            comment: '',
                                          }))
                                        );
                                        const tot = assignRubric.reduce((acc, x) => acc + Number(x.max_points || 0), 0);
                                        setScoreVal(String(Math.min(subsReq.data!.assignment.max_score, Math.round(tot * 100) / 100)));
                                      } else {
                                        setRubricScores([]);
                                      }
                                    }}
                                    aria-label={`Chấm & trả bài cho ${r.student_name}`}
                                    title="Chấm / Trả bài"
                                  >
                                    <IconEdit size={15} />
                                  </button>
                                ) : (
                                  <span className="t-sub">—</span>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {gradingSubId && (() => {
                const targetSub = subsReq.data.submissions.find((s) => s.id === gradingSubId);
                return (
                <div style={{ padding: 16, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <strong>Chấm điểm bài nộp{targetSub?.student_name ? ` — ${targetSub.student_name}` : ''}</strong>
                  {targetSub && (targetSub.submission_text || (targetSub.item_grades && targetSub.item_grades.length > 0)) && (
                    <div style={{ padding: 12, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {targetSub.submission_text && (
                        <div>
                          <div className="t-small t-muted">Bài làm trực tiếp của học viên:</div>
                          <div className="m-measure" style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>
                            <MathText text={targetSub.submission_text} />
                          </div>
                        </div>
                      )}
                      {Array.isArray(targetSub.item_grades) && targetSub.item_grades.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div className="t-small t-muted">Chi tiết câu trả lời trực tuyến:</div>
                          {targetSub.item_grades.map((g, gi) => (
                            <div key={`${g.question_id}_${gi}`} style={{ padding: 8, borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                                <strong className="t-small">Câu {gi + 1}: <MathText text={g.prompt} /></strong>
                                <Tone tone={g.grading_status === 'PENDING_REVIEW' ? 'warning' : g.is_correct ? 'success' : 'danger'}>
                                  {g.grading_status === 'PENDING_REVIEW' ? 'Chờ chấm' : `${g.earned_points}/${g.max_points}đ`}
                                </Tone>
                              </div>
                              {typeof g.student_response?.text === 'string' && g.student_response.text && (
                                <div className="t-small" style={{ marginTop: 4 }}>Trả lời: <MathText text={g.student_response.text} allowBareLatex /></div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {rubricScores.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <span className="t-small t-muted">Chấm chi tiết theo Rubric (tự động cộng tổng điểm):</span>
                      {rubricScores.map((rs, rsi) => (
                        <div key={rs.criterion_id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span style={{ flex: '2 1 180px', fontSize: 13 }}><strong>{rs.criterion}</strong> (/{rs.max_points})</span>
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={rs.max_points}
                            className="t-input tabular-nums"
                            style={{ width: 90 }}
                            aria-label={`Điểm tiêu chí ${rs.criterion}`}
                            value={rs.points}
                            onChange={(e) => {
                              const pts = Math.max(0, Math.min(rs.max_points, Number(e.target.value) || 0));
                              const next = rubricScores.map((x, idx) => (idx === rsi ? { ...x, points: pts } : x));
                              setRubricScores(next);
                              const sum = next.reduce((s, it) => s + Number(it.points || 0), 0);
                              setScoreVal(String(Math.min(subsReq.data!.assignment.max_score, Math.round(sum * 100) / 100)));
                            }}
                          />
                          <input
                            className="t-input"
                            style={{ flex: '2 1 180px' }}
                            placeholder="Ghi chú tiêu chí…"
                            value={rs.comment || ''}
                            onChange={(e) =>
                              setRubricScores((prev) => prev.map((x, idx) => (idx === rsi ? { ...x, comment: e.target.value } : x)))
                            }
                          />
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="t-form-grid">
                    <Field label={`Điểm (tối đa ${subsReq.data.assignment.max_score})`}>
                      <input type="number" step="0.5" min={0} max={subsReq.data.assignment.max_score} className="t-input tabular-nums" value={scoreVal} onChange={(e) => setScoreVal(e.target.value)} />
                    </Field>
                    <Field label="Nhận xét">
                      <input className="t-input" value={fbVal} onChange={(e) => setFbVal(e.target.value)} />
                    </Field>
                  </div>
                  <div className="t-actions">
                    <Btn variant="primary" small loading={gradingBusy} onClick={() => gradeSubmission('GRADED')}>Chấm điểm & Công bố</Btn>
                    <Btn variant="secondary" small loading={gradingBusy} onClick={() => gradeSubmission('RETURNED')}>Trả lại yêu cầu sửa</Btn>
                    <Btn variant="ghost" small onClick={() => { setGradingSubId(null); setRubricScores([]); }}>Hủy</Btn>
                  </div>
                </div>
                );
              })()}
            </div>
          )}
        </Modal>
      )}

      {deleteAssignTarget && (
        <ConfirmDialog
          title={`Xóa bài tập "${deleteAssignTarget.title}"?`}
          message="Bài tập và toàn bộ bài nộp tương ứng trong lớp sẽ bị gỡ bỏ."
          confirmLabel="Xóa bài tập"
          danger
          onCancel={() => setDeleteAssignTarget(null)}
          onConfirm={async () => {
            try {
              await masterApi.deleteClassAssignment(deleteAssignTarget.id);
              setDeleteAssignTarget(null);
              toast({ tone: 'success', title: 'Đã xóa bài tập lớp' });
              req.reload();
            } catch (e) {
              toast({ tone: 'error', title: 'Không xóa được bài tập', detail: errMsg(e) });
            }
          }}
        />
      )}
      {publishAssignTarget && (
        <Modal
          title={`${publishAssignTarget.status === 'DRAFT' ? 'Cấu hình lịch & Giao bài' : 'Cấu hình lịch làm bài tập'} · ${publishAssignTarget.title}`}
          onClose={() => setPublishAssignTarget(null)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setPublishAssignTarget(null)} disabled={assignBusy}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="publish-assign-form" loading={assignBusy}>
                {publishAssignTarget.status === 'DRAFT' ? 'Lưu lịch & Giao bài' : 'Lưu cấu hình lịch'}
              </Btn>
            </>
          }
        >
          <form id="publish-assign-form" className="t-form-grid" onSubmit={saveAndPublishAssignment}>
            <Field label="Ngày bắt đầu làm bài" hint="Bài tập chỉ hiển thị cho sinh viên từ thời điểm này. Nếu để trống, sinh viên sẽ chưa nhìn thấy bài tập.">
              <input type="datetime-local" className="t-input tabular-nums" value={assignOpenAt} onChange={(e) => setAssignOpenAt(e.target.value)} />
            </Field>
            <Field label="Hạn nộp bài" hint="Để trống nếu không giới hạn thời gian nộp bài.">
              <input type="datetime-local" className="t-input tabular-nums" value={assignDueAt} onChange={(e) => setAssignDueAt(e.target.value)} />
            </Field>
            <Field label="Số lần nộp tối đa">
              <input
                type="number"
                min={1}
                max={20}
                className="t-input tabular-nums"
                value={assignMaxAttempts}
                onChange={(e) => setAssignMaxAttempts(Number(e.target.value))}
              />
            </Field>
            <Field label="Quyền nộp lại" asDiv>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32 }}>
                <input
                  type="checkbox"
                  checked={assignAllowResubmit}
                  onChange={(e) => setAssignAllowResubmit(e.target.checked)}
                />
                <span>Cho phép học viên nộp lại trước hạn</span>
              </label>
            </Field>
          </form>
        </Modal>
      )}
    </div>
  );
};

export const ClassGradebookTab: React.FC<{ cls: ClassDetail }> = ({ cls }) => {
  const toast = useToast();
  const req = useAsync(() => masterApi.getClassGradebook(cls.id), [cls.id]);
  const appealsReq = useAsync(() => masterApi.listClassAppeals(cls.id), [cls.id]);
  const [reviewingAppeal, setReviewingAppeal] = useState<GradeAppealItem | null>(null);
  const [decision, setDecision] = useState<'UNDER_REVIEW' | 'APPROVED' | 'REJECTED'>('APPROVED');
  const [finalScore, setFinalScore] = useState('');
  const [note, setNote] = useState('');
  const [savingAppeal, setSavingAppeal] = useState(false);

  if (req.loading) return <Loading rows={4} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  const { columns, rows } = req.data;
  const appeals = appealsReq.data?.items || [];

  const submitAppealReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingAppeal) return;
    setSavingAppeal(true);
    try {
      await masterApi.reviewGradeAppeal(reviewingAppeal.id, {
        decision,
        final_score: decision === 'APPROVED' && finalScore.trim() ? Number(finalScore) : undefined,
        resolution_note: note.trim(),
      });
      toast({ tone: 'success', title: 'Đã xử lý đơn phúc khảo điểm' });
      setReviewingAppeal(null);
      appealsReq.reload();
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không xử lý được phúc khảo', detail: errMsg(ex) });
    } finally {
      setSavingAppeal(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <Card title="Bảng điểm tổng hợp lớp (Hệ 10)" padded={false}>
        {rows.length === 0 ? (
          <EmptyState title="Chưa có dữ liệu điểm" text="Điểm từ bài kiểm tra và bài tập của lớp sẽ tự động tổng hợp vào bảng điểm này." />
        ) : (
          <div className="t-table-wrap t-table-wrap--sticky">
            <table className="t-table t-table--outcomes t-sub-compact">
              <thead>
                <tr>
                  <th className="t-sticky-col-wide">Học viên</th>
                  {columns.map((col) => (
                    <th key={col.key} className="num" style={{ minWidth: 124, maxWidth: 185 }}>
                      {col.title}
                      {col.max_score ? ` (/${col.max_score})` : ''}
                    </th>
                  ))}
                  <th className="num">TB (Hệ 10)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.student_id}>
                    <td className="t-sticky-col-wide">
                      <strong style={{ whiteSpace: 'nowrap' }}>{r.full_name}</strong>
                      <span className="t-sub tabular-nums" style={{ marginTop: 2 }}>{r.code}</span>
                    </td>
                    {columns.map((col) => {
                      const entry = r.scores?.[col.key];
                      return (
                        <td key={col.key} className="num tabular-nums">
                          {entry ? fmtScore(entry.score) : '—'}
                        </td>
                      );
                    })}
                    <td className="num tabular-nums">
                      <strong>{r.average_scale_10 !== null ? fmtScore(r.average_scale_10) : '—'}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Yêu cầu phúc khảo điểm của học viên">
        {appealsReq.loading ? (
          <Loading rows={2} />
        ) : appeals.length === 0 ? (
          <EmptyState title="Chưa có đơn phúc khảo điểm nào" text="Khi học viên gửi yêu cầu phúc khảo bài kiểm tra hoặc bài tập, đơn sẽ hiển thị tại đây để Giảng viên / Trưởng bộ môn xử lý." />
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Học viên</th>
                  <th>Hạng mục</th>
                  <th className="num">Điểm cũ / Đề nghị</th>
                  <th>Lý do phúc khảo</th>
                  <th>Trạng thái</th>
                  <th className="t-actions-col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {appeals.map((ap) => (
                  <tr key={ap.id}>
                    <td><strong>{ap.student_name || ap.student_code}</strong><span className="t-sub">{ap.student_code}</span></td>
                    <td>{ap.target_title || 'Đầu điểm đánh giá'}</td>
                    <td className="num tabular-nums">
                      {fmtScore(ap.current_score)} → {fmtScore(ap.requested_score)}
                      {ap.final_score !== null && <div><strong>Chốt: {fmtScore(ap.final_score)}</strong></div>}
                    </td>
                    <td style={{ maxWidth: 280 }}>{ap.reason}</td>
                    <td><Badge kind="appealStatus" value={ap.status} /></td>
                    <td className="t-actions-col">
                      <div className="t-course-row-actions">
                        <button
                          type="button"
                          className="t-icon-action t-icon-action--primary"
                          onClick={() => {
                            setReviewingAppeal(ap);
                            setDecision(ap.status === 'PENDING' ? 'APPROVED' : ap.status);
                            setFinalScore(String(ap.requested_score ?? ap.current_score ?? ''));
                            setNote(ap.resolution_note || '');
                          }}
                          aria-label={`Xử lý đơn phúc khảo của ${ap.student_name || ap.student_code}`}
                          title="Xử lý đơn phúc khảo"
                        >
                          <IconEdit size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {reviewingAppeal && (
        <Modal
          title={`Xử lý phúc khảo: ${reviewingAppeal.target_title || ''}`}
          onClose={() => setReviewingAppeal(null)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setReviewingAppeal(null)} disabled={savingAppeal}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="appeal-review-form" loading={savingAppeal}>Lưu quyết định</Btn>
            </>
          }
        >
          <form id="appeal-review-form" className="t-form-grid" onSubmit={submitAppealReview}>
            <Field label="Quyết định xử lý" wide>
              <UiSelect className="t-input" value={decision} onChange={(e) => setDecision(e.target.value as 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED')}>
                <option value="UNDER_REVIEW">Đang xem xét đối soát</option>
                <option value="APPROVED">Chấp thuận điều chỉnh điểm</option>
                <option value="REJECTED">Từ chối điều chỉnh (giữ nguyên điểm)</option>
              </UiSelect>
            </Field>
            {decision === 'APPROVED' && (
              <Field label="Điểm chính thức sau phúc khảo" required wide>
                <input type="number" step="0.5" min={0} className="t-input tabular-nums" value={finalScore} onChange={(e) => setFinalScore(e.target.value)} required />
              </Field>
            )}
            <Field label="Ghi chú kết luận gửi học viên" wide>
              <textarea className="t-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Giải thích căn cứ điều chỉnh hoặc giữ nguyên điểm…" />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  );
};
