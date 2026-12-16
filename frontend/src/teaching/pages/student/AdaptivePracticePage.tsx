import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import {
  LiDimensionSchemaItem,
  LiMasteryLevelCode,
  LiPracticeSessionItemDto,
  masterApi,
  teachingApi,
} from '../../api';
import { MathText } from '../../components/LatexSupport';
import {
  StudentQuestionInputItem,
  StudentQuestionMediaList,
  StudentReadableCorrectAnswer,
  formatReadableStudentCorrectAnswer,
  formatReadableStudentResponse,
  isStudentResponseFilled,
  toStudentRenderQuestion,
} from '../../components/StudentQuestionInputs';
import {
  Badge,
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  StatCard,
  Tone,
  errMsg,
  fmtDateTime,
  useAsync,
  useToast,
} from '../../ui';

function pctText(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return `${Math.round(Number(val) * 1000) / 10}%`;
}

function friendlyLevelName(code?: LiMasteryLevelCode | null): string {
  if (code === 'ADVANCED') return 'Vững vàng';
  if (code === 'PROFICIENT') return 'Thành thạo';
  if (code === 'BASIC') return 'Đạt cơ bản';
  if (code === 'DEVELOPING') return 'Đang tiến bộ';
  if (code === 'NOT_MASTERED') return 'Cần củng cố';
  return 'Chưa đủ dữ liệu';
}

function overallStatTone(code?: LiMasteryLevelCode | null): 'default' | 'success' | 'warning' | 'danger' {
  if (code === 'ADVANCED' || code === 'PROFICIENT') return 'success';
  if (code === 'DEVELOPING') return 'warning';
  if (code === 'NOT_MASTERED') return 'danger';
  return 'default';
}

function sessionAccuracyTone(accuracyPct: number | null | undefined, answeredCount: number): 'default' | 'success' | 'warning' | 'danger' {
  if (!answeredCount || accuracyPct === null || accuracyPct === undefined) return 'default';
  if (accuracyPct >= 70) return 'success';
  if (accuracyPct >= 40) return 'warning';
  return 'danger';
}

function signedPctDeltaText(beforeVal: number | null | undefined, afterVal: number | null | undefined): string {
  if (
    beforeVal === null ||
    beforeVal === undefined ||
    afterVal === null ||
    afterVal === undefined ||
    Number.isNaN(Number(beforeVal)) ||
    Number.isNaN(Number(afterVal))
  ) {
    return '';
  }
  const diffPct = Math.round((Number(afterVal) - Number(beforeVal)) * 1000) / 10;
  if (diffPct === 0) return '0%';
  return `${diffPct > 0 ? '+' : ''}${diffPct}%`;
}

function friendlyLevelTone(code?: LiMasteryLevelCode | null): 'success' | 'info' | 'warning' | 'danger' | 'muted' {
  if (code === 'ADVANCED' || code === 'PROFICIENT') return 'success';
  if (code === 'BASIC') return 'info';
  if (code === 'DEVELOPING') return 'warning';
  if (code === 'NOT_MASTERED') return 'danger';
  return 'muted';
}

function resolveDimensionBadges(
  dimensions: Record<string, string> | undefined,
  schema: LiDimensionSchemaItem[] = []
): string[] {
  if (!dimensions || typeof dimensions !== 'object') return [];
  const out: string[] = [];
  for (const [key, code] of Object.entries(dimensions)) {
    if (!code) continue;
    const def = schema.find((d) => d.key === key);
    const valList = def?.values || def?.options || [];
    const hit = valList.find((v) => (v.code || v.value) === code);
    if (hit?.label) out.push(hit.label);
  }
  return out;
}

export const AdaptivePracticePage: React.FC = () => {
  const { classId = '', sessionId = '' } = useParams<{ classId: string; sessionId: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const classReq = useAsync(() => teachingApi.learnClass(classId), [classId]);
  const sessionReq = useAsync(() => masterApi.getLearnPracticeSession(sessionId), [sessionId]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, Record<string, unknown>>>({});
  const [busy, setBusy] = useState(false);
  const [showReviewInCompleted, setShowReviewInCompleted] = useState(false);
  const itemShownAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : Date.now());

  const session = sessionReq.data;
  const items = session?.items || [];

  useBreadcrumbTrail(
    session && classId
      ? [
          {
            label: classReq.data?.class?.code
              ? `Lớp ${classReq.data.class.code}`
              : classReq.data?.class?.title || 'Lớp học',
            to: `/learn/classes/${classId}`,
          },
          { label: 'Năng lực học tập', to: `/learn/classes/${classId}?tab=mastery` },
          { label: session.session_kind === 'DIAGNOSTIC' ? 'Kiểm tra đầu vào' : 'Luyện tập cá nhân hóa' },
        ]
      : []
  );

  // Tự động chọn câu đầu tiên đang PENDING khi tải phiên làm bài
  useEffect(() => {
    if (!items.length) return;
    const firstPendingIdx = items.findIndex((it) => it.status === 'PENDING');
    if (firstPendingIdx >= 0) {
      setActiveIndex(firstPendingIdx);
    }
  }, [session?.id]);

  // Reset bộ đếm thời gian câu hiện tại mỗi lần chuyển câu hoặc tải lại item mới
  const currentItem: LiPracticeSessionItemDto | undefined = items[activeIndex] || items[0];
  useEffect(() => {
    itemShownAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
  }, [currentItem?.id]);

  const dimSchema = session?.dimensions_schema || [];
  const allHandled = useMemo(
    () => items.length > 0 && items.every((it) => it.status !== 'PENDING'),
    [items]
  );

  if (sessionReq.loading && !session) {
    return <Loading label="Đang tải phiên luyện tập…" rows={6} />;
  }
  if (sessionReq.error || !session) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <ErrorState error={sessionReq.error} onRetry={sessionReq.reload} />
        <div>
          <Link className="t-btn t-btn--ghost" to={`/learn/classes/${classId}?tab=mastery`}>
            Quay về Năng lực học tập
          </Link>
        </div>
      </div>
    );
  }

  const measureElapsedMs = () => {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return Math.max(0, Math.round(nowMs - itemShownAtRef.current));
  };

  const handleSubmitCurrent = async (skip = false) => {
    if (!currentItem || currentItem.status !== 'PENDING') return;
    const draft = draftAnswers[currentItem.id] || {};
    const rq = toStudentRenderQuestion({ ...currentItem.question, id: currentItem.id });
    if (!skip && !isStudentResponseFilled(draft, rq)) {
      toast({ tone: 'info', title: 'Vui lòng chọn hoặc nhập câu trả lời trước khi nộp.' });
      return;
    }

    setBusy(true);
    try {
      const res = await masterApi.submitLearnPracticeAnswer(session.id, {
        item_id: currentItem.id,
        response: skip ? {} : draft,
        skip,
        response_time_ms: measureElapsedMs(),
      });
      sessionReq.setData(res.session);

      if (session.session_kind === 'DIAGNOSTIC' || skip) {
        const nextPendingIdx = res.session.items.findIndex((it) => it.status === 'PENDING');
        if (nextPendingIdx >= 0) {
          setActiveIndex(nextPendingIdx);
        }
      }
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể gửi câu trả lời', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async (action: 'COMPLETE' | 'ABANDON' = 'COMPLETE') => {
    setBusy(true);
    try {
      const updated = await masterApi.completeLearnPracticeSession(session.id, { action });
      sessionReq.setData(updated);
      toast({
        tone: action === 'COMPLETE' ? 'success' : 'info',
        title: action === 'COMPLETE' ? 'Đã hoàn thành phiên làm bài' : 'Đã tạm dừng phiên luyện tập',
      });
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể hoàn tất phiên', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const isClosed = session.status !== 'IN_PROGRESS';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <PageHeader
        title={session.title}
        subtitle={
          session.session_kind === 'DIAGNOSTIC'
            ? 'Bài kiểm tra đầu vào giúp hệ thống nắm bắt mức độ hiện tại ở các chủ điểm chính.'
            : 'Bài luyện tập cá nhân hóa giúp củng cố kiến thức trọng tâm.'
        }
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Badge kind="liPracticeSessionKind" value={session.session_kind} />
            <Badge kind="liPracticeSessionStatus" value={session.status} />
            <Link className="t-btn t-btn--small t-btn--ghost" to={`/learn/classes/${classId}?tab=mastery`}>
              Về Năng lực học tập
            </Link>
          </div>
        }
      />

      {/* Thanh thông tin & lưu ý nghiệp vụ tách biệt với điểm tổng kết */}
      <div className="m-semantic-notice" data-tone="info">
        <div>
          Kết quả từ phiên{' '}
          <strong>{session.session_kind === 'DIAGNOSTIC' ? 'kiểm tra đầu vào' : 'luyện tập'}</strong>{' '}
          chỉ dùng để cập nhật hồ sơ năng lực và gợi ý học tập, <strong>không tính vào bảng điểm tổng kết môn học</strong>.
        </div>
      </div>

      {/* Khi phiên đã hoàn thành hoặc dừng */}
      {isClosed && (() => {
        const overallBefore = session.result_summary?.overall_before;
        const overallAfter = session.result_summary?.overall_after;
        const overallDelta = signedPctDeltaText(overallBefore?.metric_value, overallAfter?.metric_value);
        const assessedScope =
          overallAfter?.assessed_kcs !== undefined && overallAfter?.total_kcs !== undefined
            ? ` · ${overallAfter.assessed_kcs}/${overallAfter.total_kcs} chủ điểm`
            : '';
        const overallHintParts: string[] = [];
        if (overallBefore?.metric_value !== null && overallBefore?.metric_value !== undefined) {
          overallHintParts.push(`Trước phiên: ${pctText(overallBefore.metric_value)}${overallDelta ? ` (${overallDelta})` : ''}`);
        }
        if (assessedScope) {
          overallHintParts.push(assessedScope.replace(/^ · /, ''));
        }
        const obsAfter = overallAfter?.observed_score_ratio;
        const obsBefore = overallBefore?.observed_score_ratio;
        const hasObs = obsAfter !== null && obsAfter !== undefined;
        const hasCounts =
          overallAfter?.correct_evidence_count !== undefined &&
          overallAfter?.eligible_evidence_count !== undefined &&
          overallAfter.eligible_evidence_count > 0;
        const obsHintParts: string[] = [];
        if (hasCounts) {
          obsHintParts.push(`${overallAfter.correct_evidence_count}/${overallAfter.eligible_evidence_count} câu hợp lệ`);
        }
        if (obsBefore !== null && obsBefore !== undefined) {
          obsHintParts.push(`Trước phiên: ${pctText(obsBefore)}`);
        }

        const sessionKcFallback = new Map<string, { answered: number; correct: number }>();
        for (const it of items) {
          if (!it.primary_kc_stable_key) continue;
          const prev = sessionKcFallback.get(it.primary_kc_stable_key) || { answered: 0, correct: 0 };
          if (it.status === 'SUBMITTED') {
            prev.answered += 1;
            if (it.is_correct) prev.correct += 1;
          }
          sessionKcFallback.set(it.primary_kc_stable_key, prev);
        }

        return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="t-stats">
            <StatCard
              label="Trả lời đúng phiên này"
              value={`${session.correct_items}/${session.answered_items}`}
              tone={sessionAccuracyTone(session.accuracy_pct, session.answered_items)}
              hint={`Đã làm ${session.answered_items}/${session.total_items} câu · Tỷ lệ đúng ${session.accuracy_pct ?? 0}%`}
            />
            <StatCard
              label="Năng lực tích lũy toàn môn"
              value={pctText(overallAfter?.metric_value)}
              tone={overallStatTone(overallAfter?.mastery_level_code)}
              hint={overallHintParts.join(' · ') || 'Cập nhật mới nhất'}
            />
            <StatCard
              label="Tỷ lệ đúng tích lũy"
              value={hasObs ? pctText(obsAfter) : '—'}
              tone={
                hasObs
                  ? obsAfter >= 0.7
                    ? 'success'
                    : obsAfter >= 0.5
                      ? 'warning'
                      : 'danger'
                  : 'default'
              }
              hint={obsHintParts.join(' · ') || 'Toàn bộ quá trình học hợp lệ'}
            />
            <StatCard
              label="Hoàn thành lúc"
              value={session.completed_at ? fmtDateTime(session.completed_at) : fmtDateTime(session.updated_at)}
            />
          </div>

          <Card
            title="Cập nhật mức độ nắm vững theo chủ điểm"
            actions={
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Btn small onClick={() => setShowReviewInCompleted((v) => !v)}>
                  {showReviewInCompleted ? 'Ẩn chi tiết từng câu' : 'Xem lại bài làm'}
                </Btn>
                <Btn
                  small
                  variant="primary"
                  onClick={() => navigate(`/learn/classes/${classId}?tab=mastery`)}
                >
                  Quay về Năng lực học tập
                </Btn>
              </div>
            }
          >
            {!session.result_summary?.kc_changes?.length ? (
              <EmptyState
                title="Chưa có thay đổi rõ rệt sau phiên này"
                text="Hãy tiếp tục hoàn thành thêm bài tập hoặc bài kiểm tra để theo dõi sự tiến bộ."
              />
            ) : (
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Chủ điểm kiến thức</th>
                      <th>Nhóm kỹ năng</th>
                      <th style={{ textAlign: 'right' }}>Trong phiên</th>
                      <th style={{ textAlign: 'right' }}>Trước phiên</th>
                      <th style={{ textAlign: 'right' }}>Sau phiên</th>
                      <th>Mức hiện tại</th>
                    </tr>
                  </thead>
                  <tbody>
                    {session.result_summary.kc_changes.map((chg) => {
                      const deltaText =
                        chg.delta !== null && chg.delta !== undefined
                          ? `${chg.delta > 0 ? '+' : ''}${Math.round(chg.delta * 1000) / 10}%`
                          : '';
                      const fb = sessionKcFallback.get(chg.kc_stable_key);
                      const sessAnswered = chg.session_answered_count ?? fb?.answered ?? 0;
                      const sessCorrect = chg.session_correct_count ?? fb?.correct ?? 0;
                      const excludedRevealed = chg.session_excluded_revealed_count ?? 0;
                      const deltaColor =
                        chg.delta && chg.delta > 0
                          ? 'var(--status-success)'
                          : chg.delta && chg.delta < 0
                            ? 'var(--status-danger)'
                            : 'var(--text-muted)';
                      return (
                        <tr key={chg.kc_stable_key}>
                          <td>
                            <strong>{chg.kc_name}</strong>
                          </td>
                          <td>{chg.group_name || '—'}</td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>
                            <div>
                              {sessAnswered > 0 ? `${sessCorrect}/${sessAnswered} đúng` : 'Bỏ qua'}
                            </div>
                            {excludedRevealed > 0 && (
                              <div className="t-small t-muted">Đã xem đáp án trước đó</div>
                            )}
                          </td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>
                            {pctText(chg.before_value)}
                          </td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>
                            <div>
                              <strong>{pctText(chg.after_value)}</strong>
                              {deltaText && (
                                <span
                                  className="t-small"
                                  style={{
                                    marginLeft: 6,
                                    color: deltaColor,
                                  }}
                                >
                                  ({deltaText})
                                </span>
                              )}
                            </div>
                            {chg.after_evidence_count !== undefined && chg.after_evidence_count > 0 && (
                              <div className="t-small t-muted">
                                {chg.after_correct_count ?? 0}/{chg.after_evidence_count} câu tích lũy
                              </div>
                            )}
                          </td>
                          <td>
                            <Tone tone={friendlyLevelTone(chg.after_level_code)}>
                              {friendlyLevelName(chg.after_level_code)}
                            </Tone>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {showReviewInCompleted && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {items.map((it, idx) => {
                const rq = toStudentRenderQuestion({ ...it.question, id: it.id });
                const ca = it.grade?.correct_answer as StudentReadableCorrectAnswer | undefined;
                const dimLabels = resolveDimensionBadges(it.dimensions, dimSchema);
                return (
                  <Card
                    key={it.id}
                    title={`Câu ${idx + 1}${it.primary_kc_name ? ` — ${it.primary_kc_name}` : ''}`}
                    actions={
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {dimLabels.map((lbl) => (
                          <Tone key={lbl} tone="neutral">
                            {lbl}
                          </Tone>
                        ))}
                        {it.status === 'PENDING' ? (
                          <Tone tone="muted">Chưa làm</Tone>
                        ) : it.status === 'SKIPPED' ? (
                          <Tone tone="muted">Đã bỏ qua</Tone>
                        ) : it.is_correct ? (
                          <Tone tone="success">Chính xác</Tone>
                        ) : (
                          <Tone tone="danger">Chưa chính xác</Tone>
                        )}
                      </div>
                    }
                  >
                    <div className="m-measure" style={{ marginBottom: 8 }}>
                      <MathText text={rq.prompt} />
                    </div>
                    <StudentQuestionMediaList q={rq} style={{ marginBottom: 12 }} />
                    <div className="t-sub" style={{ marginBottom: 6 }}>
                      <strong>Câu trả lời của bạn:</strong>{' '}
                      {it.status === 'PENDING'
                        ? 'Chưa trả lời'
                        : it.status === 'SKIPPED'
                          ? 'Đã bỏ qua'
                          : formatReadableStudentResponse(rq.question_type, it.response, rq.options, rq)}
                    </div>
                    {session.session_kind === 'PRACTICE' && it.grade?.correct_answer && (
                      <div className="t-sub" style={{ marginBottom: 4 }}>
                        <strong>Đáp án đúng:</strong>{' '}
                        {rq.question_type === 'QUESTION_GROUP' && ca?.children && rq.child_questions
                          ? rq.child_questions
                              .map(
                                (cq, ci) =>
                                  `(${ci + 1}) ${formatReadableStudentCorrectAnswer(
                                    cq.question_type,
                                    ca.children?.[cq.id],
                                    cq.options,
                                    cq
                                  )}`
                              )
                              .join(' · ')
                          : formatReadableStudentCorrectAnswer(rq.question_type, ca, rq.options, rq)}
                      </div>
                    )}
                    {session.session_kind === 'PRACTICE' && it.grade?.explanation && (
                      <div className="t-sub" style={{ marginTop: 4 }}>
                        <strong>Giải thích:</strong> <MathText text={it.grade.explanation} />
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
        );
      })()}

      {/* Khi phiên đang IN_PROGRESS */}
      {!isClosed && currentItem && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Thanh điều hướng câu hỏi */}
          <Card>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <span className="tabular-nums" style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                  Tiến độ: <strong>{session.answered_items}/{session.total_items}</strong> câu
                </span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Btn small variant="ghost" disabled={busy} onClick={() => handleComplete('ABANDON')}>
                    Tạm dừng
                  </Btn>
                  <Btn
                    small
                    variant={allHandled ? 'primary' : 'secondary'}
                    disabled={busy}
                    onClick={() => handleComplete('COMPLETE')}
                  >
                    Hoàn thành & Xem tổng kết
                  </Btn>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {items.map((it, idx) => {
                  const isCurrent = idx === activeIndex;
                  let bg = 'var(--bg-surface-subtle)';
                  let color = 'var(--text-primary)';
                  let border = '1px solid var(--border-subtle)';
                  if (it.status === 'SUBMITTED') {
                    if (session.session_kind === 'PRACTICE') {
                      bg = it.is_correct ? 'var(--status-success-bg, var(--bg-surface-subtle))' : 'var(--status-danger-bg, var(--bg-surface-subtle))';
                      color = it.is_correct ? 'var(--status-success)' : 'var(--status-danger)';
                    } else {
                      bg = 'var(--accent-primary)';
                      color = 'var(--text-on-accent, var(--bg-surface))';
                    }
                  } else if (it.status === 'SKIPPED') {
                    color = 'var(--text-muted)';
                  }
                  if (isCurrent) {
                    border = '2px solid var(--accent-primary)';
                  }
                  return (
                    <button
                      key={it.id}
                      type="button"
                      className="tabular-nums"
                      onClick={() => setActiveIndex(idx)}
                      style={{
                        minWidth: 38,
                        height: 36,
                        padding: '0 10px',
                        borderRadius: 'var(--radius-md)',
                        background: bg,
                        color,
                        border,
                        fontWeight: isCurrent ? 700 : 600,
                        cursor: 'pointer',
                      }}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>

          {/* Không gian câu hỏi hiện tại */}
          {(() => {
            const rq = toStudentRenderQuestion({ ...currentItem.question, id: currentItem.id });
            const isLocked = currentItem.status !== 'PENDING';
            const value = isLocked
              ? currentItem.response || {}
              : draftAnswers[currentItem.id] || {};
            const dimLabels = resolveDimensionBadges(currentItem.dimensions, dimSchema);
            const ca = currentItem.grade?.correct_answer as StudentReadableCorrectAnswer | undefined;
            const nextPendingIdx = items.findIndex((it, i) => i > activeIndex && it.status === 'PENDING');
            const anyPendingIdx = items.findIndex((it) => it.status === 'PENDING');
            const targetNextIdx = nextPendingIdx >= 0 ? nextPendingIdx : anyPendingIdx;

            return (
              <Card
                title={`Câu ${currentItem.item_order}/${session.total_items}${currentItem.primary_kc_name ? ` — ${currentItem.primary_kc_name}` : ''}`}
                actions={
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {dimLabels.map((lbl) => (
                      <Tone key={lbl} tone="neutral">
                        {lbl}
                      </Tone>
                    ))}
                    <span className="t-sub tabular-nums" style={{ margin: 0 }}>
                      {currentItem.max_points} điểm
                    </span>
                  </div>
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {currentItem.selection_reason && (
                    <div className="t-sub" style={{ margin: 0 }}>
                      Lý do gợi ý: <strong>{currentItem.selection_reason}</strong>
                    </div>
                  )}

                  <StudentQuestionInputItem
                    q={rq}
                    value={value}
                    namePrefix={`ap_${session.id}_${currentItem.id}`}
                    labelPrefix={`Câu ${currentItem.item_order}`}
                    disabled={busy || isLocked}
                    onChange={(nextVal) =>
                      setDraftAnswers((prev) => ({
                        ...prev,
                        [currentItem.id]: nextVal,
                      }))
                    }
                  />

                  {!isLocked && (
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between', flexWrap: 'wrap', paddingTop: 4 }}>
                      <Btn small variant="ghost" disabled={busy} onClick={() => handleSubmitCurrent(true)}>
                        Bỏ qua câu này
                      </Btn>
                      <Btn small variant="primary" disabled={busy} onClick={() => handleSubmitCurrent(false)}>
                        {session.session_kind === 'PRACTICE' ? 'Kiểm tra đáp án' : 'Lưu câu trả lời'}
                      </Btn>
                    </div>
                  )}

                  {isLocked && currentItem.grade && (
                    <div
                      className={`ls-quiz-feedback ${
                        currentItem.status === 'SKIPPED'
                          ? ''
                          : currentItem.grade.is_correct
                            ? 'is-correct'
                            : 'is-wrong'
                      }`}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong>
                          {currentItem.status === 'SKIPPED'
                            ? 'Đã bỏ qua câu hỏi này'
                            : session.session_kind === 'DIAGNOSTIC'
                              ? '✓ Đã ghi nhận câu trả lời'
                              : currentItem.grade.is_correct
                                ? '✓ Chính xác'
                                : '✗ Chưa chính xác'}
                        </strong>
                        {session.session_kind === 'PRACTICE' && currentItem.status !== 'SKIPPED' && (
                          <span className="tabular-nums t-small">
                            {currentItem.grade.earned_points}/{currentItem.grade.max_points} điểm
                          </span>
                        )}
                      </div>

                      {currentItem.grade.feedback && (
                        <div style={{ marginTop: 6 }}>
                          <MathText text={currentItem.grade.feedback} allowBareLatex />
                        </div>
                      )}

                      {session.session_kind === 'PRACTICE' && ca && (
                        <div className="t-small" style={{ marginTop: 6 }}>
                          <strong>Đáp án đúng:</strong>{' '}
                          {rq.question_type === 'QUESTION_GROUP' && ca.children && rq.child_questions ? (
                            <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 4 }}>
                              {rq.child_questions.map((cq, ci) => (
                                <div key={cq.id}>
                                  Ý {ci + 1}:{' '}
                                  <MathText
                                    text={formatReadableStudentCorrectAnswer(
                                      cq.question_type,
                                      ca.children?.[cq.id],
                                      cq.options,
                                      cq
                                    )}
                                    allowBareLatex
                                  />
                                </div>
                              ))}
                            </div>
                          ) : (
                            <MathText
                              text={formatReadableStudentCorrectAnswer(rq.question_type, ca, rq.options, rq)}
                              allowBareLatex
                            />
                          )}
                        </div>
                      )}

                      {session.session_kind === 'PRACTICE' && currentItem.grade.explanation && (
                        <div className="t-sub" style={{ marginTop: 6 }}>
                          <strong>Giải thích:</strong> <MathText text={currentItem.grade.explanation} allowBareLatex />
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                        {targetNextIdx >= 0 ? (
                          <Btn small variant="primary" onClick={() => setActiveIndex(targetNextIdx)}>
                            Câu tiếp theo
                          </Btn>
                        ) : (
                          <Btn small variant="primary" disabled={busy} onClick={() => handleComplete('COMPLETE')}>
                            Hoàn thành & Xem tổng kết
                          </Btn>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            );
          })()}
        </div>
      )}
    </div>
  );
};
