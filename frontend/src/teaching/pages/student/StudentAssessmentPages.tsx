/**
 * Trang Bài kiểm tra (Exams với đồng hồ đếm ngược, lưu nháp tự động) & Bài tập (Assignments) cho Học viên.
 * Có thể dùng độc lập (/learn/exams, /learn/assignments) hoặc nhúng trong Không gian Lớp môn học (prop classId).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import {
  AssignmentItemGrade,
  AssignmentQuestionItem,
  AssignmentSubmissionRow,
  ClassExamItem,
  ExamAttemptDetail,
  ExamQuestionAttemptItem,
  GradeAppealItem,
  QuestionType,
  StudentAssignmentItem,
  StudentExamItem,
  masterApi,
} from '../../api';
import { IconBolt, IconEye, IconMessageSquare, IconPlus } from '../../components/Icons';
import {
  LatexInputControl,
  MathText,
} from '../../components/LatexSupport';
import {
  StudentQuestionInputItem,
  StudentQuestionMediaList,
  StudentRenderQuestion,
  formatReadableStudentCorrectAnswer,
  formatReadableStudentResponse,
  isStudentResponseFilled,
} from '../../components/StudentQuestionInputs';
import {
  Badge,
  Btn,
  Card,
  CodeChip,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  PageHeader,
  SearchInput,
  SearchableSelect,
  Tone,
  errMsg,
  fmtDateTime,
  fmtScore,
  label,
  normalizeViText,
  useAsync,
  useToast,
  useUnsavedWarning,
  NumberInput,
} from '../../ui';

const SCORING_POLICY_LABELS: Record<string, string> = {
  HIGHEST: 'Lấy điểm cao nhất',
  LATEST: 'Lấy lượt nộp cuối',
  AVERAGE: 'Trung bình các lượt',
  FIRST: 'Lấy lượt đầu tiên',
};

const readFileAsBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('Không đọc được tệp đã chọn.'));
    r.readAsDataURL(file);
  });

const formatReadableAnswer = (
  questionType: QuestionType,
  resp: Record<string, unknown> | null | undefined,
  options: Array<{ id: string; text: string }> = [],
  q?: Partial<StudentRenderQuestion>
): string => formatReadableStudentResponse(questionType, resp, options, q);

const formatReadableCorrectAnswer = (
  questionType: QuestionType,
  ca: Record<string, unknown> | undefined,
  options: Array<{ id: string; text: string }> = [],
  q?: Partial<StudentRenderQuestion>
): string => formatReadableStudentCorrectAnswer(questionType, ca, options, q);

const formatStudentAnswerText = (
  grade: AssignmentItemGrade,
  questions: AssignmentQuestionItem[] = []
): string => {
  const q = questions.find((x) => x.id === grade.question_id);
  return formatReadableAnswer(grade.question_type, grade.student_response, q?.options || [], q);
};

const formatCorrectAnswerText = (
  grade: AssignmentItemGrade,
  questions: AssignmentQuestionItem[] = []
): string => {
  const q = questions.find((x) => x.id === grade.question_id);
  return formatReadableCorrectAnswer(grade.question_type, grade.correct_answer as Record<string, unknown> | undefined, q?.options || [], q);
};

const isQuestionAnswered = (
  resp: Record<string, unknown> | undefined,
  q?: Partial<StudentRenderQuestion>
): boolean => isStudentResponseFilled(resp, q);

const QuestionResponseInputs: React.FC<{
  questions: StudentRenderQuestion[];
  answers: Record<string, Record<string, unknown>>;
  namePrefix: string;
  anchorPrefix?: string;
  onSetAnswer: (qId: string, val: Record<string, unknown>) => void;
}> = ({ questions, answers, namePrefix, anchorPrefix, onSetAnswer }) => (
  <div className="t-list">
    {questions.map((q, idx) => (
      <div key={q.id} id={anchorPrefix ? `${anchorPrefix}_${q.id}` : undefined} className="ls-block-surface">
        <div style={{ marginBottom: 8 }}>
          <strong>Câu {idx + 1}</strong>{' '}
          <span className="t-muted t-small tabular-nums">({q.points} điểm)</span>
        </div>
        <StudentQuestionInputItem
          q={q}
          value={answers[q.id] || {}}
          namePrefix={namePrefix}
          labelPrefix={`Câu ${idx + 1}`}
          onChange={(val) => onSetAnswer(q.id, val)}
        />
      </div>
    ))}
  </div>
);

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

// Chống StrictMode double-POST khi mở mới lượt làm bài kiểm tra
const inflightExamStarts = new Map<string, Promise<{ exam: ClassExamItem; attempt: ExamAttemptDetail }>>();

function startStudentExamDedup(examId: string): Promise<{ exam: ClassExamItem; attempt: ExamAttemptDetail }> {
  const existing = inflightExamStarts.get(examId);
  if (existing) return existing;
  const p = masterApi.startStudentExam(examId).finally(() => {
    inflightExamStarts.delete(examId);
  });
  inflightExamStarts.set(examId, p);
  return p;
}

export const StudentExamAttemptPage: React.FC = () => {
  const { examId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const attemptIdParam = sp.get('attemptId');
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const backTo =
    (location.state as { backTo?: string } | null)?.backTo || '/learn/exams';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exam, setExam] = useState<ClassExamItem | null>(null);
  const [attempt, setAttempt] = useState<ExamAttemptDetail | null>(null);
  const [answers, setAnswers] = useState<Record<string, Record<string, unknown>>>({});
  const [remainingSec, setRemainingSec] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;
  const autoSubmittedRef = useRef(false);

  const isSubmitted = Boolean(attempt?.submitted_at && attempt?.grading_status !== 'IN_PROGRESS');

  useBreadcrumbTrail(
    exam && attempt
      ? [
          { label: 'Bài kiểm tra', to: backTo },
          { label: exam.title },
          { label: isSubmitted ? `Kết quả lượt #${attempt.attempt_number}` : `Làm bài (Lượt #${attempt.attempt_number})` },
        ]
      : [{ label: 'Bài kiểm tra', to: backTo }, { label: 'Làm bài kiểm tra' }]
  );

  useUnsavedWarning(Boolean(attempt && !isSubmitted && dirty && !submitting));

  const applyLoadedAttempt = useCallback((loadedExam: ClassExamItem, loadedAttempt: ExamAttemptDetail) => {
    setExam(loadedExam);
    setAttempt(loadedAttempt);
    setAnswers(((loadedAttempt.answers || {}) as Record<string, Record<string, unknown>>));
    setRemainingSec(loadedAttempt.remaining_seconds ?? loadedExam.time_limit_minutes * 60);
    setDirty(false);
    autoSubmittedRef.current = false;
  }, []);

  const loadSession = useCallback(async (forceNew = false) => {
    if (!examId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data =
        attemptIdParam && !forceNew
          ? await masterApi.getStudentExamAttempt(attemptIdParam)
          : await startStudentExamDedup(examId);
      applyLoadedAttempt(data.exam, data.attempt);
    } catch (err) {
      // Nếu đã hết lượt nhưng vừa bấm tải lại trang không kèm attemptId -> nạp lượt mới nhất để xem kết quả
      try {
        const listRes = await masterApi.listStudentExams();
        const found = listRes.items.find((it) => it.id === examId);
        const latestSub = found?.attempts?.[0];
        if (latestSub && latestSub.submitted_at) {
          const fallbackData = await masterApi.getStudentExamAttempt(latestSub.id);
          applyLoadedAttempt(fallbackData.exam, fallbackData.attempt);
          setSp({ attemptId: latestSub.id }, { replace: true });
          return;
        }
      } catch {
        // ignore fallback lookup errors
      }
      setLoadError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, [examId, attemptIdParam, applyLoadedAttempt, setSp]);

  useEffect(() => {
    void loadSession(false);
  }, [loadSession]);

  const handleSubmit = useCallback(async (isAutoTimeout = false) => {
    const cur = attemptRef.current;
    if (!cur || cur.submitted_at || submitting) return;
    setSubmitting(true);
    try {
      const res = await masterApi.submitStudentExamAttempt(cur.id, answersRef.current);
      setExam(res.exam);
      setAttempt(res.attempt);
      setDirty(false);
      setSp({ attemptId: res.attempt.id }, { replace: true });
      const msg =
        res.attempt.grading_status === 'AUTO_GRADED'
          ? `Hệ thống đã tự động chấm: ${res.attempt.total_score}/${res.attempt.max_score} điểm`
          : `Đã ghi nhận phần tự động (${res.attempt.auto_score} điểm) · Chờ giảng viên chấm tự luận`;
      toast({
        tone: 'success',
        title: isAutoTimeout ? 'Hết giờ làm bài — hệ thống đã tự động nộp bài' : 'Đã nộp bài kiểm tra thành công',
        detail: msg,
      });
    } catch (ex) {
      toast({ tone: 'error', title: 'Không nộp được bài kiểm tra', detail: errMsg(ex) });
    } finally {
      setSubmitting(false);
    }
  }, [setSp, submitting, toast]);

  const submitRef = useRef(handleSubmit);
  submitRef.current = handleSubmit;

  // Đồng hồ đếm ngược 1s mỗi giây khi bài kiểm tra đang làm
  useEffect(() => {
    if (!attempt?.id || isSubmitted) return undefined;
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          if (!autoSubmittedRef.current) {
            autoSubmittedRef.current = true;
            void submitRef.current(true);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [attempt?.id, isSubmitted]);

  // Tự động lưu nháp mỗi 25s nếu học viên có thay đổi câu trả lời
  useEffect(() => {
    if (!attempt?.id || isSubmitted) return undefined;
    const autoSave = window.setInterval(() => {
      if (!dirtyRef.current) return;
      masterApi
        .saveStudentExamAttempt(attempt.id, answersRef.current)
        .then(() => setDirty(false))
        .catch(() => {
          // non-blocking
        });
    }, 25000);
    return () => window.clearInterval(autoSave);
  }, [attempt?.id, isSubmitted]);

  const setAnswer = (questionId: string, val: Record<string, unknown>) => {
    setAnswers((prev) => ({ ...prev, [questionId]: val }));
    setDirty(true);
  };

  const handleSaveDraft = async () => {
    if (!attempt || isSubmitted) return;
    setSavingDraft(true);
    try {
      await masterApi.saveStudentExamAttempt(attempt.id, answers);
      setDirty(false);
      toast({ tone: 'info', title: 'Đã lưu tạm bài làm kiểm tra' });
    } catch (ex) {
      toast({ tone: 'error', title: 'Lưu tạm thất bại', detail: errMsg(ex) });
    } finally {
      setSavingDraft(false);
    }
  };

  if (loading) {
    return (
      <div className="t-page">
        <Loading rows={5} />
      </div>
    );
  }

  if (loadError || !exam || !attempt) {
    return (
      <div className="t-page">
        <PageHeader
          title="Không mở được bài kiểm tra"
          actions={
            <Btn onClick={() => navigate(backTo)}>← Quay lại danh sách bài kiểm tra</Btn>
          }
        />
        <ErrorState error={new Error(loadError || 'Không tìm thấy dữ liệu bài kiểm tra.')} onRetry={() => loadSession(false)} />
      </div>
    );
  }

  const questions = attempt.questions || [];
  const answeredCount = questions.filter((q) => isQuestionAnswered(answers[q.id], q)).length;
  const isUrgent = !isSubmitted && remainingSec <= 60;

  return (
    <div className="t-page">
      <PageHeader
        title={`${exam.title} — Lượt #${attempt.attempt_number}`}
        subtitle={
          <span className="t-sub tabular-nums">
            {questions.length} câu hỏi · Tổng {attempt.max_score || exam.total_points} điểm · Điểm đạt {exam.pass_score_pct}%
            {exam.description ? <> · <MathText text={exam.description} /></> : ''}
          </span>
        }
        actions={
          <div className="t-actions">
            <Btn variant="ghost" onClick={() => navigate(backTo)} disabled={submitting}>
              ← Quay lại
            </Btn>
            {!isSubmitted ? (
              <>
                <div className={`m-timer-pill${isUrgent ? ' m-timer-pill--urgent' : ''}`} aria-live="polite">
                  Còn lại: {formatCountdown(remainingSec)}
                </div>
                <Btn onClick={handleSaveDraft} loading={savingDraft} disabled={submitting}>
                  Lưu tạm
                </Btn>
                <Btn variant="primary" loading={submitting} onClick={() => void handleSubmit(false)}>
                  Nộp bài
                </Btn>
              </>
            ) : (
              exam.max_attempts > attempt.attempt_number && (
                <Btn
                  variant="primary"
                  onClick={() => {
                    setSp({}, { replace: true });
                    void loadSession(true);
                  }}
                >
                  Làm lại lượt mới
                </Btn>
              )
            )}
          </div>
        }
      />

      {isSubmitted ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            className={
              attempt.grading_status === 'PENDING_MANUAL'
                ? 'm-semantic-notice m-semantic-notice--warning'
                : attempt.passed === false
                  ? 'm-semantic-notice m-semantic-notice--warning'
                  : 'm-semantic-notice m-semantic-notice--success'
            }
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 16 }}>
                Kết quả lượt làm #{attempt.attempt_number}
              </strong>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Badge kind="gradingStatus" value={attempt.grading_status} />
                {attempt.passed !== null && attempt.passed !== undefined && (
                  <Tone tone={attempt.passed ? 'success' : 'danger'}>
                    {attempt.passed ? `Đạt (>= ${attempt.pass_score_pct ?? exam.pass_score_pct}%)` : `Chưa đạt (< ${attempt.pass_score_pct ?? exam.pass_score_pct}%)`}
                  </Tone>
                )}
              </div>
            </div>
            <div className="tabular-nums" style={{ marginTop: 8, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <span>
                Tổng điểm: <strong style={{ fontSize: 18 }}>{attempt.total_score}/{attempt.max_score}</strong>
                {attempt.max_score > 0 && ` (${Math.round((attempt.total_score / attempt.max_score) * 100)}%)`}
              </span>
              <span>
                Tự động chấm (trắc nghiệm / Đúng-Sai / Điền khuyết):{' '}
                <strong>
                  {attempt.auto_score}
                  {attempt.auto_max_score ? `/${attempt.auto_max_score}` : ''} điểm
                </strong>
              </span>
              {(attempt.manual_max_score ?? 0) > 0 && (
                <span>
                  Tự luận: <strong>{attempt.manual_score}/{attempt.manual_max_score} điểm</strong>
                  {attempt.grading_status === 'PENDING_MANUAL' && ' (đang chờ giảng viên chấm)'}
                </span>
              )}
            </div>
            {attempt.teacher_feedback && (
              <div className="m-measure" style={{ marginTop: 8 }}>
                <strong>Nhận xét giảng viên:</strong> <MathText text={attempt.teacher_feedback} />
              </div>
            )}
          </div>

          <Card title={`Chi tiết bài làm & đáp án (${questions.length} câu)`}>
            <div className="t-list">
              {questions.map((q: ExamQuestionAttemptItem, idx) => {
                const stuText = formatReadableAnswer(q.question_type, q.response, q.options, q);
                const correctText = formatReadableCorrectAnswer(q.question_type, q.correct_answer as Record<string, unknown> | undefined, q.options, q);
                return (
                  <div key={q.id} className="ls-block-surface">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                      <strong className="m-measure">
                        Câu {idx + 1}: <MathText text={q.prompt} />
                      </strong>
                      {q.grade && (
                        <Tone tone={q.grade.grading_status === 'PENDING_REVIEW' ? 'warning' : q.grade.is_correct ? 'success' : 'danger'}>
                          {q.grade.grading_status === 'PENDING_REVIEW'
                            ? `Chờ GV chấm (${q.grade.max_points} điểm)`
                            : `${q.grade.earned_points}/${q.grade.max_points} điểm`}
                        </Tone>
                      )}
                    </div>
                    <StudentQuestionMediaList q={q} style={{ marginTop: 8 }} />
                    <div className="t-small" style={{ marginTop: 8 }}>
                      <strong>Câu trả lời của bạn:</strong> <MathText text={stuText} allowBareLatex />
                    </div>
                    {correctText && !q.grade?.is_correct && q.grade?.grading_status !== 'PENDING_REVIEW' && (
                      <div className="t-small" style={{ marginTop: 4 }}>
                        <strong>Đáp án đúng:</strong> <MathText text={correctText} allowBareLatex />
                      </div>
                    )}
                    {q.grade?.feedback && (
                      <div className="t-small t-muted" style={{ marginTop: 4 }}><MathText text={q.grade.feedback} /></div>
                    )}
                    {q.explanation && (
                      <div className="t-small t-muted m-measure" style={{ marginTop: 4 }}>
                        <strong>Giải thích:</strong> <MathText text={q.explanation} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      ) : (
        <div className="exam-workspace-grid">
          <Card title={`Nội dung đề kiểm tra (${questions.length} câu)`}>
            <QuestionResponseInputs
              questions={questions}
              answers={answers}
              namePrefix={`exam_${attempt.id}`}
              anchorPrefix="exam-q"
              onSetAnswer={setAnswer}
            />
          </Card>

          <aside className="exam-workspace-side" aria-label="Bảng điều hướng câu hỏi">
            <Card title="Tổng quan bài làm">
              <div className="t-small t-muted tabular-nums" style={{ marginBottom: 12 }}>
                Đã trả lời: <strong>{answeredCount}/{questions.length}</strong> câu
              </div>
              <div className="exam-q-nav-grid" style={{ marginBottom: 16 }}>
                {questions.map((q, idx) => {
                  const answered = isQuestionAnswered(answers[q.id], q);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      className={`exam-q-nav-btn${answered ? ' is-answered' : ''}`}
                      onClick={() => document.getElementById(`exam-q-${q.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                      aria-label={`Đi tới câu ${idx + 1}${answered ? ' (đã trả lời)' : ''}`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <Btn onClick={handleSaveDraft} loading={savingDraft} disabled={submitting}>
                  Lưu tạm bài làm
                </Btn>
                <Btn variant="primary" loading={submitting} onClick={() => void handleSubmit(false)}>
                  Nộp bài kiểm tra ({answeredCount}/{questions.length})
                </Btn>
              </div>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
};

export const StudentExamsPage: React.FC<{ classId?: string }> = ({ classId }) => {
  const navigate = useNavigate();
  const toast = useToast();
  const res = useAsync(() => masterApi.listStudentExams({ class_id: classId }), [classId]);
  const appealsReq = useAsync(() => masterApi.listStudentAppeals({ class_id: classId }), [classId]);
  const [busy, setBusy] = useState(false);
  const [appealTarget, setAppealTarget] = useState<{
    target_type: 'EXAM';
    attempt_id: string;
    title: string;
    current_score: number;
    max_score: number;
  } | null>(null);
  const [appealReason, setAppealReason] = useState('');
  const [appealReqScore, setAppealReqScore] = useState('');

  const backToPath = classId ? `/learn/classes/${classId}?tab=exams` : '/learn/exams';

  const openExamWorkspace = (examItem: StudentExamItem, attemptId?: string) => {
    const query = attemptId ? `?attemptId=${encodeURIComponent(attemptId)}` : '';
    navigate(`/learn/exams/${examItem.id}/take${query}`, { state: { backTo: backToPath } });
  };

  const submitExamAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealTarget) return;
    setBusy(true);
    try {
      await masterApi.createGradeAppeal({
        target_type: 'EXAM',
        submission_or_attempt_id: appealTarget.attempt_id,
        reason: appealReason.trim(),
        requested_score: appealReqScore.trim() ? Number(appealReqScore) : undefined,
      });
      toast({ tone: 'success', title: 'Đã gửi đơn phúc khảo bài kiểm tra' });
      setAppealTarget(null);
      setAppealReason('');
      setAppealReqScore('');
      appealsReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không gửi được đơn phúc khảo', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const [examFilter, setExamFilter] = useState<'ALL' | 'TODO' | 'DONE'>('ALL');
  const [examQuery, setExamQuery] = useState('');

  const appealByAttempt = new Map<string, GradeAppealItem>();
  for (const ap of appealsReq.data?.items || []) {
    if (ap.target_type === 'EXAM' && !appealByAttempt.has(ap.submission_or_attempt_id)) {
      appealByAttempt.set(ap.submission_or_attempt_id, ap);
    }
  }

  const allExams = res.data?.items || [];
  const filteredExams = useMemo(() => {
    const qNorm = normalizeViText(examQuery);
    const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
    return allExams.filter((ex) => {
      const hasSubmitted = ex.attempts.some((a) => Boolean(a.submitted_at));
      if (examFilter === 'TODO' && (!ex.can_start && hasSubmitted)) return false;
      if (examFilter === 'DONE' && !hasSubmitted) return false;
      if (tokens.length > 0) {
        const hay = normalizeViText(`${ex.title} ${ex.class_code} ${ex.class_title}`);
        if (!tokens.every((tk) => hay.includes(tk))) return false;
      }
      return true;
    });
  }, [allExams, examFilter, examQuery]);

  const mainBody = (
    <>
      {res.loading && <Loading rows={3} />}
      {res.error && <ErrorState error={res.error} onRetry={res.reload} />}
      {res.data && res.data.items.length === 0 && (
        <EmptyState title="Chưa có bài kiểm tra nào" text="Khi giảng viên mở bài kiểm tra cho lớp môn học, đề thi sẽ hiển thị tại đây." />
      )}
      {res.data && res.data.items.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="t-toolbar">
            <SearchInput value={examQuery} onChange={setExamQuery} placeholder="Tìm bài kiểm tra, lớp học..." label="Tìm bài kiểm tra" />
            <SearchableSelect
              searchable={false}
              ariaLabel="Lọc bài kiểm tra"
              value={examFilter}
              onChange={(v) => setExamFilter(v as 'ALL' | 'TODO' | 'DONE')}
              options={[
                { value: 'ALL', label: `Tất cả bài kiểm tra (${allExams.length})` },
                {
                  value: 'TODO',
                  label: `Cần làm (${allExams.filter((ex) => ex.can_start || !ex.attempts.some((a) => Boolean(a.submitted_at))).length})`,
                },
                {
                  value: 'DONE',
                  label: `Đã nộp (${allExams.filter((ex) => ex.attempts.some((a) => Boolean(a.submitted_at))).length})`,
                },
              ]}
            />
          </div>

          {filteredExams.length === 0 ? (
            <EmptyState title="Không tìm thấy bài kiểm tra phù hợp" text="Thử đổi bộ lọc trạng thái hoặc từ khóa tìm kiếm." />
          ) : (
            <div className="t-list">
              {filteredExams.map((ex) => (
                <Card
                  key={ex.id}
                  title={
                    <span className="t-title-inline">
                      {ex.title} <Badge kind="examStatus" value={ex.status} />
                    </span>
                  }
                  actions={
                    ex.can_start && (
                      <Btn small variant="primary" onClick={() => openExamWorkspace(ex)}>
                        {ex.in_progress_attempt_id ? 'Tiếp tục làm bài' : ex.attempts_used > 0 ? 'Làm lại lượt mới' : 'Bắt đầu làm bài'}
                      </Btn>
                    )
                  }
                >
                  <div className="t-small t-muted" style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <CodeChip>{ex.class_code}</CodeChip>
                    <span>
                      {ex.class_title} · {ex.question_count} câu ({ex.total_points} điểm) · Thời gian: <strong className="tabular-nums">{ex.time_limit_minutes} phút</strong> · Tối đa <strong className="tabular-nums">{ex.attempts_used}/{ex.max_attempts}</strong> lượt
                      {ex.close_at && <> · Hạn đóng: {fmtDateTime(ex.close_at)}</>}
                    </span>
                  </div>
              {ex.description && <p className="m-measure" style={{ margin: '0 0 8px' }}><MathText text={ex.description} /></p>}
              {ex.effective_score !== null && (
                <div className="m-semantic-notice m-semantic-notice--success">
                  Điểm chính thức ({SCORING_POLICY_LABELS[ex.scoring_policy] || 'Điểm tổng kết'}): <strong className="tabular-nums">{ex.effective_score}/{ex.total_points}</strong> (<span className="tabular-nums">{ex.effective_pct}%</span>) · {ex.passed ? 'Đạt' : 'Chưa đạt'}
                </div>
              )}
              {ex.attempts.length > 0 && (
                <div className="t-table-wrap" style={{ marginTop: 12 }}>
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th className="t-num-col">Lượt</th>
                        <th>Trạng thái</th>
                        <th className="t-num-col">Điểm tự động</th>
                        <th className="t-num-col">Điểm tự luận</th>
                        <th className="t-num-col">Tổng điểm</th>
                        <th className="t-date-col">Nộp lúc</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ex.attempts.map((a) => {
                        const attAppeal = appealByAttempt.get(a.id);
                        return (
                          <tr key={a.id}>
                            <td className="t-num-col tabular-nums">#{a.attempt_number}</td>
                            <td><Badge kind="gradingStatus" value={a.grading_status} /></td>
                            <td className="t-num-col tabular-nums">{fmtScore(a.auto_score)}</td>
                            <td className="t-num-col tabular-nums">{fmtScore(a.manual_score)}</td>
                            <td className="t-num-col tabular-nums"><strong>{fmtScore(a.total_score)}/{fmtScore(a.max_score)}</strong></td>
                            <td className="t-date-col">{fmtDateTime(a.submitted_at)}</td>
                            <td className="t-actions-col">
                              <div className="t-course-row-actions">
                                {a.submitted_at ? (
                                  <button
                                    type="button"
                                    className="t-icon-action"
                                    onClick={() => openExamWorkspace(ex, a.id)}
                                    aria-label={`Xem kết quả lượt #${a.attempt_number}`}
                                    title="Xem kết quả làm bài"
                                  >
                                    <IconEye size={15} />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="t-icon-action t-icon-action--primary"
                                    onClick={() => openExamWorkspace(ex)}
                                    aria-label={`Làm tiếp lượt #${a.attempt_number}`}
                                    title="Làm tiếp bài kiểm tra"
                                  >
                                    <IconBolt size={15} />
                                  </button>
                                )}
                                {attAppeal ? (
                                  <Badge kind="appealStatus" value={attAppeal.status} />
                                ) : a.submitted_at ? (
                                  <button
                                    type="button"
                                    className="t-icon-action"
                                    onClick={() => {
                                      setAppealTarget({
                                        target_type: 'EXAM',
                                        attempt_id: a.id,
                                        title: `${ex.title} (#${a.attempt_number})`,
                                        current_score: a.total_score,
                                        max_score: a.max_score,
                                      });
                                      setAppealReason('');
                                      setAppealReqScore(String(a.total_score));
                                    }}
                                    aria-label={`Gửi phúc khảo lượt #${a.attempt_number}`}
                                    title="Gửi đơn phúc khảo"
                                  >
                                    <IconMessageSquare size={15} />
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ))}
            </div>
          )}
        </div>
      )}

      {appealTarget && (
        <Modal
          title={`Gửi đơn phúc khảo: ${appealTarget.title}`}
          onClose={() => setAppealTarget(null)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setAppealTarget(null)} disabled={busy}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="exam-appeal-form" loading={busy}>Gửi phúc khảo</Btn>
            </>
          }
        >
          <form id="exam-appeal-form" className="t-form-grid" onSubmit={submitExamAppeal}>
            <Field label={`Điểm đề nghị xem xét lại (hiện tại ${appealTarget.current_score}/${appealTarget.max_score})`} wide>
              <NumberInput
                step="0.5"
                min={0}
                max={appealTarget.max_score}
                className="t-input tabular-nums"
                value={appealReqScore}
                onChange={(e) => setAppealReqScore(e.target.value)}
              />
            </Field>
            <Field label="Lý do đề nghị phúc khảo" required wide>
              <textarea
                className="t-input"
                rows={4}
                required
                minLength={5}
                value={appealReason}
                onChange={(e) => setAppealReason(e.target.value)}
                placeholder="Trình bày rõ câu hỏi hoặc phần tự luận cần chấm phúc khảo…"
              />
            </Field>
          </form>
        </Modal>
      )}
    </>
  );

  if (classId) return mainBody;

  return (
    <div className="t-page">
      <PageHeader
        title="Bài kiểm tra & Đánh giá"
        subtitle={res.data ? `Tổng ${res.data.items.length.toLocaleString('vi-VN')} bài kiểm tra` : undefined}
      />
      {mainBody}
    </div>
  );
};

export const StudentAssignmentsPage: React.FC<{ classId?: string }> = ({ classId }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const targetAssignmentParam = searchParams.get('assignment') || '';
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const res = useAsync(() => masterApi.listStudentAssignments({ class_id: classId }), [classId]);
  const appealsReq = useAsync(() => masterApi.listStudentAppeals({ class_id: classId }), [classId]);
  const [editing, setEditing] = useState<StudentAssignmentItem | null>(null);
  const [submittedResult, setSubmittedResult] = useState<AssignmentSubmissionRow | null>(null);
  const [answers, setAnswers] = useState<Record<string, Record<string, unknown>>>({});
  const [submissionText, setSubmissionText] = useState('');
  const [submissionLink, setSubmissionLink] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<Array<{ title?: string; name?: string; file_name?: string; url: string; mime_type?: string; size_bytes?: number }>>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [appealTarget, setAppealTarget] = useState<{
    submission_id: string;
    title: string;
    current_score: number | null;
    max_score: number;
  } | null>(null);
  const [appealReason, setAppealReason] = useState('');
  const [appealReqScore, setAppealReqScore] = useState('');

  const openEditor = (item: StudentAssignmentItem) => {
    setEditing(item);
    setSubmittedResult(null);
    const draft = item.latest_submission?.status === 'DRAFT' ? item.latest_submission : null;
    setAnswers(draft?.answers && typeof draft.answers === 'object' ? draft.answers : {});
    setSubmissionText(draft?.submission_text || '');
    setSubmissionLink(draft?.submission_link || '');
    setUploadedFiles(Array.isArray(draft?.attachments) ? draft!.attachments.filter((f) => (f.url && !f.url.includes('https://') ? true : f.file_name !== undefined)) : []);
    setErr(null);
  };

  const openResultViewer = (item: StudentAssignmentItem, sub: AssignmentSubmissionRow) => {
    setEditing(item);
    setSubmittedResult(sub);
    setErr(null);
  };

  useEffect(() => {
    if (!targetAssignmentParam || !res.data?.items?.length) return;
    const match = res.data.items.find((a) => a.id === targetAssignmentParam);
    if (!match) return;
    if (match.can_submit) {
      openEditor(match);
    } else if (match.latest_submission) {
      openResultViewer(match, match.latest_submission);
    } else {
      openEditor(match);
    }
    const next = new URLSearchParams(searchParams);
    next.delete('assignment');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetAssignmentParam, res.data?.items]);

  const setQuestionAnswer = (qId: string, val: Record<string, unknown>) => {
    setAnswers((prev) => ({ ...prev, [qId]: val }));
  };

  const handleFileChosen = async (file: File) => {
    if (!editing) return;
    setUploadingFile(true);
    setErr(null);
    try {
      const b64 = await readFileAsBase64(file);
      const saved = await masterApi.uploadAssignmentFile(editing.id, {
        file_name: file.name,
        mime_type: file.type,
        content_base64: b64,
      });
      setUploadedFiles((prev) => [...prev, saved]);
      push('Đã tải lên tệp bài làm', saved.file_name || file.name, 'success');
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSave = async (submitNow: boolean) => {
    if (!editing) return;
    setBusy(true);
    setErr(null);
    const mergedAttachments = [
      ...uploadedFiles.map((f) => ({ title: f.file_name || f.name || f.title || 'Tệp đính kèm', name: f.file_name || f.name, file_name: f.file_name, url: f.url })),
      ...(submissionLink.trim() ? [{ title: 'Liên kết bài làm', url: submissionLink.trim() }] : []),
    ];
    const body = {
      submission_text: submissionText,
      submission_link: submissionLink,
      answers,
      attachments: mergedAttachments,
    };
    try {
      if (submitNow) {
        const resultSub = await masterApi.submitStudentAssignment(editing.id, body);
        setSubmittedResult(resultSub);
        push(
          resultSub.status === 'GRADED' ? 'Đã nộp bài & chấm điểm tự động' : 'Đã nộp bài tập thành công',
          resultSub.status === 'GRADED' && resultSub.score !== null ? `Điểm đạt: ${resultSub.score}/${editing.max_score}` : '',
          'success'
        );
        res.reload();
      } else {
        await masterApi.saveStudentAssignmentDraft(editing.id, body);
        push('Đã lưu bản nháp bài tập', '', 'info');
        setEditing(null);
        res.reload();
      }
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setBusy(false);
    }
  };

  const submitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealTarget) return;
    setBusy(true);
    try {
      await masterApi.createGradeAppeal({
        target_type: 'ASSIGNMENT',
        submission_or_attempt_id: appealTarget.submission_id,
        reason: appealReason.trim(),
        requested_score: appealReqScore.trim() ? Number(appealReqScore) : undefined,
      });
      push('Đã gửi đơn phúc khảo điểm bài tập', '', 'success');
      setAppealTarget(null);
      setAppealReason('');
      setAppealReqScore('');
      appealsReq.reload();
    } catch (ex) {
      push('Không gửi được đơn phúc khảo', errMsg(ex), 'error');
    } finally {
      setBusy(false);
    }
  };

  const [assignFilter, setAssignFilter] = useState<'ALL' | 'TODO' | 'DONE'>('ALL');
  const [assignQuery, setAssignQuery] = useState('');

  const appealBySubmission = new Map<string, GradeAppealItem>();
  for (const ap of appealsReq.data?.items || []) {
    if (ap.target_type === 'ASSIGNMENT' && !appealBySubmission.has(ap.submission_or_attempt_id)) {
      appealBySubmission.set(ap.submission_or_attempt_id, ap);
    }
  }

  const allAssignments = res.data?.items || [];
  const filteredAssignments = useMemo(() => {
    const qNorm = normalizeViText(assignQuery);
    const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
    return allAssignments.filter((a) => {
      const sub = a.latest_submission;
      const isDone = Boolean(sub && sub.status !== 'DRAFT');
      if (assignFilter === 'TODO' && isDone) return false;
      if (assignFilter === 'DONE' && !isDone) return false;
      if (tokens.length > 0) {
        const hay = normalizeViText(`${a.title} ${a.class_code} ${a.class_title}`);
        if (!tokens.every((tk) => hay.includes(tk))) return false;
      }
      return true;
    });
  }, [allAssignments, assignFilter, assignQuery]);

  const body = (
    <>
      {res.loading && <Loading rows={3} />}
      {res.error && <ErrorState error={res.error} onRetry={res.reload} />}
      {res.data && res.data.items.length === 0 && (
        <EmptyState title="Chưa có bài tập nào được giao" text="Khi giảng viên giao bài tập mới cho lớp môn học, bài tập sẽ hiển thị tại đây." />
      )}
      {res.data && res.data.items.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="t-toolbar">
            <SearchInput value={assignQuery} onChange={setAssignQuery} placeholder="Tìm tên bài tập, lớp học..." label="Tìm bài tập" />
            <SearchableSelect
              searchable={false}
              ariaLabel="Lọc bài tập"
              value={assignFilter}
              onChange={(v) => setAssignFilter(v as 'ALL' | 'TODO' | 'DONE')}
              options={[
                { value: 'ALL', label: `Tất cả bài tập (${allAssignments.length})` },
                {
                  value: 'TODO',
                  label: `Chưa nộp / Nháp (${allAssignments.filter((a) => !a.latest_submission || a.latest_submission.status === 'DRAFT').length})`,
                },
                {
                  value: 'DONE',
                  label: `Đã nộp (${allAssignments.filter((a) => Boolean(a.latest_submission && a.latest_submission.status !== 'DRAFT')).length})`,
                },
              ]}
            />
          </div>

          {filteredAssignments.length === 0 ? (
            <EmptyState title="Không tìm thấy bài tập phù hợp" text="Thử đổi bộ lọc hoặc từ khóa tìm kiếm." />
          ) : (
            <div className="t-list">
              {filteredAssignments.map((a) => {
            const sub = a.latest_submission;
            const subAppeal = sub ? appealBySubmission.get(sub.id) : undefined;
            return (
              <Card
                key={a.id}
                title={
                  <span className="t-title-inline">
                    {a.title}
                    {sub ? (
                      <Badge kind="gradingStatus" value={sub.status} />
                    ) : (
                      <Tone tone={a.is_overdue ? 'danger' : 'warning'}>{a.is_overdue ? 'Quá hạn nộp' : 'Chưa nộp'}</Tone>
                    )}
                  </span>
                }
                actions={
                  <div className="t-actions">
                    {sub && sub.status !== 'DRAFT' && (
                      <Btn small onClick={() => openResultViewer(a, sub)}>
                        Xem bài làm
                      </Btn>
                    )}
                    {a.can_submit && (
                      <Btn small variant="primary" onClick={() => openEditor(a)}>
                        {sub?.status === 'DRAFT'
                          ? 'Làm tiếp & Nộp bài'
                          : a.submitted_count > 0
                            ? 'Làm lại bài'
                            : a.submission_type === 'ONLINE_DIRECT' || (a.questions && a.questions.length > 0)
                              ? 'Làm bài trực tiếp'
                              : 'Làm & Nộp bài'}
                      </Btn>
                    )}
                    {sub && (sub.status === 'GRADED' || sub.status === 'RETURNED') && !subAppeal && (
                      <Btn
                        small
                        onClick={() => {
                          setAppealTarget({
                            submission_id: sub.id,
                            title: a.title,
                            current_score: sub.score,
                            max_score: a.max_score,
                          });
                          setAppealReason('');
                          setAppealReqScore(sub.score !== null ? String(sub.score) : '');
                        }}
                      >
                        Phúc khảo
                      </Btn>
                    )}
                  </div>
                }
              >
                <div className="t-small t-muted" style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <CodeChip>{a.class_code}</CodeChip>
                  <span>
                    {a.class_title} · Hình thức: {label('submissionType', a.submission_type)} · Thang điểm: <strong className="tabular-nums">{a.max_score}</strong> · Đã nộp <strong className="tabular-nums">{a.submitted_count}/{a.max_attempts}</strong> lần
                    {a.open_at && <> · Mở từ: <span className="tabular-nums">{fmtDateTime(a.open_at)}</span></>}
                    {a.due_at && <> · Hạn nộp: <span className="tabular-nums">{fmtDateTime(a.due_at)}</span></>}
                  </span>
                </div>
                <p className="m-measure" style={{ whiteSpace: 'pre-wrap' }}><MathText text={a.instructions} /></p>

                {Array.isArray(a.rubric) && a.rubric.length > 0 && (
                  <div style={{ marginTop: 8, padding: 10, borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)' }}>
                    <strong className="t-small">Tiêu chí chấm điểm (Rubric):</strong>
                    <ul className="t-small" style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                      {a.rubric.map((rb) => (
                        <li key={rb.id}>
                          {rb.criterion} — <strong className="tabular-nums">{rb.max_points} điểm</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {sub && sub.status !== 'DRAFT' && (
                  <div className={sub.status === 'GRADED' ? 'm-semantic-notice m-semantic-notice--success' : 'm-semantic-notice'} style={{ marginTop: 12 }}>
                    <div>
                      <strong>Bài nộp lần #{sub.attempt_number}</strong> ({fmtDateTime(sub.submitted_at)})
                      {sub.score !== null ? (
                        <> · Điểm chính thức: <strong className="tabular-nums">{sub.score}/{a.max_score}</strong></>
                      ) : sub.auto_score !== null && sub.auto_score !== undefined ? (
                        <> · Tự động chấm: <strong className="tabular-nums">{sub.auto_score}/{a.max_score}</strong> (chờ GV chấm tự luận)</>
                      ) : null}
                    </div>
                    {Array.isArray(sub.item_grades) && sub.item_grades.length > 0 && (
                      <div className="t-small tabular-nums" style={{ marginTop: 4 }}>
                        Kết quả câu hỏi trực tuyến: đúng {sub.item_grades.filter((g) => g.is_correct && g.grading_status === 'GRADED').length}/{sub.item_grades.length} câu
                        {sub.item_grades.some((g) => g.grading_status === 'PENDING_REVIEW') ? ' (có câu tự luận chờ GV chấm)' : ''}
                      </div>
                    )}
                    {sub.submission_text && (
                      <div className="t-small m-measure" style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>
                        <strong>Bài làm trực tiếp:</strong> {sub.submission_text.length > 260 ? `${sub.submission_text.slice(0, 260)}…` : sub.submission_text}
                      </div>
                    )}
                    {Array.isArray(sub.attachments) && sub.attachments.length > 0 && (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                        {sub.attachments.map((att, ai) => (
                          <a key={ai} href={att.url} target="_blank" rel="noopener noreferrer" className="t-small t-row-link">
                            {att.file_name || att.name || att.title || 'Tệp đã nộp'}
                          </a>
                        ))}
                      </div>
                    )}
                    {Array.isArray(sub.rubric_scores) && sub.rubric_scores.length > 0 && (
                      <ul className="t-small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                        {sub.rubric_scores.map((rs) => (
                          <li key={rs.criterion_id}>
                            {rs.criterion}: <strong className="tabular-nums">{rs.points}/{rs.max_points}</strong>
                            {rs.comment ? ` — ${rs.comment}` : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                    {sub.teacher_feedback && (
                      <div className="t-small" style={{ marginTop: 4 }}>Nhận xét giảng viên: {sub.teacher_feedback}</div>
                    )}
                    {subAppeal && (
                      <div className="t-small" style={{ marginTop: 6, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span>Đơn phúc khảo:</span>
                        <Badge kind="appealStatus" value={subAppeal.status} />
                        {subAppeal.resolution_note && <span>· {subAppeal.resolution_note}</span>}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
            </div>
          )}
        </div>
      )}

      {editing && (
        <Modal
          title={submittedResult ? `Kết quả bài tập: ${editing.title}` : `Làm bài tập: ${editing.title}`}
          onClose={() => { if (!busy && !uploadingFile) { setEditing(null); setSubmittedResult(null); } }}
          width={760}
          footer={
            submittedResult ? (
              <>
                {editing.can_submit && editing.allow_resubmit && editing.submitted_count < editing.max_attempts && (
                  <Btn variant="secondary" onClick={() => openEditor(editing)}>
                    Làm lại lượt mới
                  </Btn>
                )}
                <Btn variant="primary" onClick={() => { setEditing(null); setSubmittedResult(null); }}>
                  Đóng kết quả
                </Btn>
              </>
            ) : (
              <>
                <Btn variant="ghost" onClick={() => { setEditing(null); setSubmittedResult(null); }} disabled={busy || uploadingFile}>Hủy</Btn>
                <Btn onClick={() => handleSave(false)} disabled={busy || uploadingFile}>Lưu nháp</Btn>
                <Btn variant="primary" loading={busy} disabled={uploadingFile} onClick={() => handleSave(true)}>Nộp bài &amp; Xem kết quả</Btn>
              </>
            )
          }
        >
          {submittedResult ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className={submittedResult.status === 'GRADED' ? 'm-semantic-notice m-semantic-notice--success' : 'm-semantic-notice'}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong>Kết quả nộp lần #{submittedResult.attempt_number}</strong>
                  <Badge kind="gradingStatus" value={submittedResult.status} />
                </div>
                <div className="tabular-nums" style={{ marginTop: 6 }}>
                  {submittedResult.score !== null ? (
                    <>
                      Điểm đạt: <strong>{submittedResult.score}/{editing.max_score}</strong> (
                      {Math.round((Number(submittedResult.score) / Math.max(1, Number(editing.max_score))) * 100)}%)
                    </>
                  ) : submittedResult.auto_score !== null && submittedResult.auto_score !== undefined ? (
                    <>
                      Điểm phần tự động chấm: <strong>{submittedResult.auto_score}/{editing.max_score}</strong> · Phần tự luận đang chờ giảng viên chấm
                    </>
                  ) : (
                    <>Đã ghi nhận bài làm trực tiếp lúc {fmtDateTime(submittedResult.submitted_at)} · Đang chờ giảng viên chấm điểm</>
                  )}
                </div>
                {submittedResult.teacher_feedback && (
                  <div className="t-small m-measure" style={{ marginTop: 6 }}>
                    <strong>Nhận xét:</strong> <MathText text={submittedResult.teacher_feedback} />
                  </div>
                )}
              </div>

              {Array.isArray(submittedResult.item_grades) && submittedResult.item_grades.length > 0 && (
                <div className="t-list">
                  {submittedResult.item_grades.map((g, gi) => {
                    const correctTxt = formatCorrectAnswerText(g, editing.questions);
                    const matchedQ = editing.questions?.find((qq) => qq.id === g.question_id);
                    return (
                      <div key={`${g.question_id}_${gi}`} className="ls-block-surface">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                          <strong className="m-measure">Câu {gi + 1}: <MathText text={g.prompt} /></strong>
                          <Tone tone={g.grading_status === 'PENDING_REVIEW' ? 'warning' : g.is_correct ? 'success' : 'danger'}>
                            {g.grading_status === 'PENDING_REVIEW' ? 'Chờ GV chấm' : `${g.earned_points}/${g.max_points} điểm`}
                          </Tone>
                        </div>
                        {matchedQ && <StudentQuestionMediaList q={matchedQ} style={{ marginTop: 8 }} />}
                        <div className="t-small" style={{ marginTop: 6 }}>
                          <strong>Câu trả lời của bạn:</strong> <MathText text={formatStudentAnswerText(g, editing.questions)} allowBareLatex />
                        </div>
                        {correctTxt && !g.is_correct && (
                          <div className="t-small" style={{ marginTop: 4 }}>
                            <strong>Đáp án đúng:</strong> <MathText text={correctTxt} allowBareLatex />
                          </div>
                        )}
                        {g.feedback && (
                          <div className="t-small t-muted" style={{ marginTop: 4 }}><MathText text={g.feedback} /></div>
                        )}
                        {g.explanation && (
                          <div className="t-small t-muted m-measure" style={{ marginTop: 4 }}>
                            <strong>Giải thích:</strong> <MathText text={g.explanation} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {submittedResult.submission_text && (
                <div className="ls-block-surface">
                  <strong className="t-small">Nội dung bài làm trực tiếp đã nộp</strong>
                  <div className="m-measure" style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>
                    <MathText text={submittedResult.submission_text} />
                  </div>
                </div>
              )}

              {Array.isArray(submittedResult.rubric_scores) && submittedResult.rubric_scores.length > 0 && (
                <div className="ls-block-surface">
                  <strong className="t-small">Chi tiết điểm theo tiêu chí (Rubric)</strong>
                  <ul className="t-small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {submittedResult.rubric_scores.map((rs) => (
                      <li key={rs.criterion_id}>
                        {rs.criterion}: <strong className="tabular-nums">{rs.points}/{rs.max_points}</strong>
                        {rs.comment ? ` — ${rs.comment}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {Array.isArray(submittedResult.attachments) && submittedResult.attachments.length > 0 && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {submittedResult.attachments.map((att, ai) => (
                    <a key={ai} href={att.url} target="_blank" rel="noopener noreferrer" className="t-btn t-btn--small">
                      {att.file_name || att.name || att.title || 'Tệp / Liên kết đã nộp'}
                    </a>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="t-form-grid">
              {editing.instructions && (
                <div
                  className="t-field--wide"
                  style={{
                    padding: 12,
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-surface-subtle)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong className="t-small">Yêu cầu &amp; Hướng dẫn làm bài</strong>
                    <Badge kind="submissionType" value={editing.submission_type} />
                  </div>
                  <div className="m-measure t-small" style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>
                    <MathText text={editing.instructions} />
                  </div>
                </div>
              )}

              {Array.isArray(editing.questions) && editing.questions.length > 0 && (
                <div className="t-field--wide">
                  <QuestionResponseInputs
                    questions={editing.questions}
                    answers={answers}
                    namePrefix={`assign_${editing.id}`}
                    onSetAnswer={setQuestionAnswer}
                  />
                </div>
              )}

              {(editing.submission_type === 'ONLINE_DIRECT' ||
                editing.submission_type === 'TEXT' ||
                editing.submission_type === 'MIXED' ||
                !editing.questions?.length) && (
                <Field
                  label={editing.questions && editing.questions.length > 0 ? 'Ghi chú / Lời giải trình bày thêm (tùy chọn)' : 'Nội dung bài làm trực tiếp'}
                  required={(!editing.questions || editing.questions.length === 0) && (editing.submission_type === 'ONLINE_DIRECT' || editing.submission_type === 'TEXT')}
                  wide
                >
                  <LatexInputControl
                    as="textarea"
                    rows={editing.questions && editing.questions.length > 0 ? 3 : 6}
                    value={submissionText}
                    onChange={setSubmissionText}
                    placeholder="Nhập câu trả lời, phân tích hoặc lời giải trực tiếp trên phần mềm (có thể chèn công thức LaTeX)…"
                    ariaLabel="Nội dung bài làm trực tiếp"
                    toggleLabel="Chèn công thức LaTeX"
                  />
                </Field>
              )}

              {(editing.submission_type === 'FILE' || editing.submission_type === 'MIXED') && (
                <Field asDiv label="Đính kèm tệp bài làm (PDF, DOC, DOCX, XLS, XLSX, PPTX, ZIP, Ảnh — tối đa 25 MB)" wide>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div>
                      <label className="t-btn t-btn--small" style={{ cursor: 'pointer' }}>
                        {uploadingFile ? 'Đang tải tệp…' : <><IconPlus size={14} /> Chọn tệp bài làm</>}
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.png,.jpg,.jpeg,.webp"
                          style={{ display: 'none' }}
                          disabled={uploadingFile}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleFileChosen(f);
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>
                    </div>
                    {uploadedFiles.length > 0 && (
                      <div className="t-list">
                        {uploadedFiles.map((f, fi) => (
                          <div key={fi} className="t-list-item" style={{ padding: '6px 10px' }}>
                            <a href={f.url} target="_blank" rel="noopener noreferrer" className="t-small t-row-link">
                              {f.file_name || f.name || f.title || 'Tệp đính kèm'}
                            </a>
                            <Btn small variant="ghost" onClick={() => setUploadedFiles((prev) => prev.filter((_, idx) => idx !== fi))}>
                              Gỡ
                            </Btn>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Field>
              )}

              {(editing.submission_type === 'LINK' || editing.submission_type === 'MIXED') && (
                <Field label="Liên kết bài nộp / Google Docs / GitHub (https://...)" wide>
                  <input type="url" className="t-input" value={submissionLink} onChange={(e) => setSubmissionLink(e.target.value)} placeholder="https://..." />
                </Field>
              )}

              {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
            </div>
          )}
        </Modal>
      )}

      {appealTarget && (
        <Modal
          title={`Gửi đơn phúc khảo: ${appealTarget.title}`}
          onClose={() => setAppealTarget(null)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setAppealTarget(null)} disabled={busy}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="assign-appeal-form" loading={busy}>Gửi phúc khảo</Btn>
            </>
          }
        >
          <form id="assign-appeal-form" className="t-form-grid" onSubmit={submitAppeal}>
            <Field label={`Điểm đề nghị xem xét lại (hiện tại ${appealTarget.current_score ?? '—'}/${appealTarget.max_score})`} wide>
              <NumberInput
                step="0.5"
                min={0}
                max={appealTarget.max_score}
                className="t-input tabular-nums"
                value={appealReqScore}
                onChange={(e) => setAppealReqScore(e.target.value)}
              />
            </Field>
            <Field label="Lý do đề nghị phúc khảo" required wide>
              <textarea
                className="t-input"
                rows={4}
                required
                minLength={5}
                value={appealReason}
                onChange={(e) => setAppealReason(e.target.value)}
                placeholder="Trình bày rõ phần bài làm hoặc tiêu chí Rubric cần đối soát lại…"
              />
            </Field>
          </form>
        </Modal>
      )}
    </>
  );

  if (classId) return body;

  return (
    <div className="t-page">
      <PageHeader
        title="Bài tập được giao"
        subtitle={res.data ? `Tổng ${res.data.items.length.toLocaleString('vi-VN')} bài tập` : undefined}
      />
      {body}
    </div>
  );
};
