import React, { useState } from 'react';
import { buildYouTubeEmbedUrl, buildYouTubeWatchUrl, isValidYouTubeVideoId } from '../../../shared/youtube.mjs';
import {
  BlockDisplayConfig,
  LessonBlock,
  MarkerSubmitResult,
  QuestionSpec,
  QuizBlockState,
  QuizKind,
  QuizSubmitResult,
  Resource,
  StudentVideoMarker,
  TabBlockItem,
  VideoQuizMarker,
  VideoWatchProgress,
  WikiPageItem,
} from './api';
import { InteractiveVideoPlayer } from './studio/InteractiveVideoPlayer';
import { gradeQuestionInMemory } from './studio/videoAdapter';
import { Btn, SmartImage, Tone } from './ui';
import { WikiAnnotatedText, WikiReaderProvider } from './WikiText';
import { LatexFormula, MathText } from './components/LatexSupport';
import {
  StudentQuestionInputItem,
  isStudentResponseFilled,
  toStudentRenderQuestion,
} from './components/StudentQuestionInputs';
import { IconAudio, IconChevronDown, IconClipboard, IconFile, IconLink, IconPuzzle } from './components/Icons';
import { DocumentInlineViewer } from './components/DocumentInlineViewer';

/**
 * Trình phát YouTube an toàn (dành cho khối youtube tĩnh không gắn mốc câu hỏi tương tác).
 */
export const YouTubeEmbed: React.FC<{
  videoId: string;
  title?: string;
  startSeconds?: number;
  description?: string;
}> = ({ videoId, title, startSeconds = 0, description }) => {
  const [loaded, setLoaded] = useState(false);
  if (!isValidYouTubeVideoId(videoId)) {
    return <div className="t-notice t-notice--danger">Video không hợp lệ.</div>;
  }
  const watchUrl = buildYouTubeWatchUrl(videoId, startSeconds);
  return (
    <figure style={{ margin: 0 }}>
      {title && <strong style={{ display: 'block', marginBottom: 8 }}>{title}</strong>}
      <div className="t-video">
        {!loaded && (
          <button
            type="button"
            onClick={() => setLoaded(true)}
            aria-label={`Phát video ${title || ''}`}
            style={{
              position: 'absolute',
              inset: 0,
              border: 0,
              padding: 0,
              cursor: 'pointer',
              background: 'transparent',
            }}
          >
            <img
              src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                width: 68,
                height: 48,
                borderRadius: 12,
                background: 'var(--color-dark-950)',
                color: 'var(--color-white)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          </button>
        )}
        {loaded && (
          <iframe
            src={`${buildYouTubeEmbedUrl(videoId, startSeconds)}&autoplay=1`}
            title={title || 'Video YouTube'}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
          />
        )}
      </div>
      <figcaption className="t-video-caption">
        <span>{description}</span>
        <a href={watchUrl} target="_blank" rel="noopener noreferrer">
          Mở trên YouTube ↗
        </a>
      </figcaption>
    </figure>
  );
};

export const CALLOUT_TITLES: Record<string, string> = {
  learning_objective: 'Mục tiêu',
  definition: 'Định nghĩa',
  remember: 'Ghi nhớ',
  note: 'Lưu ý',
  warning: 'Cảnh báo',
  exam_tip: 'Mẹo làm bài',
  summary: 'Tóm tắt',
};

export const QUIZ_KIND_LABELS: Record<QuizKind, string> = {
  PRE_LESSON: 'Khởi động đầu bài',
  MID_LESSON: 'Kiểm tra giữa bài',
  POST_LESSON: 'Tổng kết cuối bài',
  QUICK_CHECK: 'Câu hỏi kiểm tra nhanh',
  PRACTICE: 'Tự luyện tập',
};

export const SUBMISSION_TYPE_LABELS: Record<string, string> = {
  TEXT: 'Soạn văn bản trực tiếp',
  FILE: 'Nộp tệp đính kèm',
  BOTH: 'Văn bản hoặc tệp đính kèm',
  EXTERNAL: 'Nộp qua liên kết bài tập',
};

export interface RenderCtx {
  onDownload?: (resourceId: string) => void;
  resources?: Record<
    string,
    Partial<Resource> & { title: string; file_name: string | null; available: boolean; stream_url?: string | null }
  >;
  onCheck?: (blockId: string, optionId: string) => Promise<{ correct: boolean; feedback: string }>;
  answers?: Record<string, string>;
  onAnswer?: (blockId: string, optionId: string) => void;
  previewMode?: boolean;
  viewerRole?: 'STUDENT' | 'INSTRUCTOR';
  videoMarkers?: Array<StudentVideoMarker | VideoQuizMarker>;
  videoProgress?: Record<string, VideoWatchProgress>;
  quizStates?: Record<string, QuizBlockState>;
  onSaveVideoProgress?: (payload: {
    block_id: string;
    last_position_sec: number;
    watched_seconds: number;
    duration_sec: number;
    playback_rate?: number;
    is_visible?: boolean;
    segments?: Array<{ start_sec: number; end_sec: number; is_visible?: boolean }>;
    events?: Array<{
      idempotency_key: string;
      start_sec: number;
      end_sec: number;
      playback_rate?: number;
      is_visible?: boolean;
    }>;
  }) => Promise<unknown>;
  onSubmitVideoMarker?: (
    markerId: string,
    payload: { idempotency_key: string; response: Record<string, unknown> }
  ) => Promise<MarkerSubmitResult>;
  onSubmitQuizBlock?: (
    blockId: string,
    payload: { idempotency_key: string; responses: Record<string, Record<string, unknown>> }
  ) => Promise<QuizSubmitResult>;
  onOpenAssignmentBlock?: (blockId: string) => Promise<void>;
  wikiPages?: WikiPageItem[];
  onOpenWikiPage?: (page: WikiPageItem) => void;
}

const LegacyQuestion: React.FC<{ block: LessonBlock; ctx: RenderCtx }> = ({ block, ctx }) => {
  const [result, setResult] = useState<{ optionId: string; correct: boolean; feedback: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const choose = async (optionId: string) => {
    ctx.onAnswer?.(block.id, optionId);
    if (ctx.onCheck && !ctx.previewMode) {
      setBusy(true);
      try {
        const r = await ctx.onCheck(block.id, optionId);
        setResult({ optionId, ...r });
      } finally {
        setBusy(false);
      }
    } else {
      const opts: Array<{ id?: string; text?: string; is_correct?: boolean; feedback?: string }> = Array.isArray(block.content.options)
        ? block.content.options
        : [];
      const o = opts.find((x) => x.id === optionId);
      setResult({
        optionId,
        correct: Boolean(o?.is_correct),
        feedback: o?.feedback || (o?.is_correct ? 'Chính xác!' : 'Chưa đúng.'),
      });
    }
  };
  const legacyOpts: Array<{ id?: string; text?: string; is_correct?: boolean; feedback?: string }> = Array.isArray(block.content.options)
    ? block.content.options
    : [];
  return (
    <div className="t-question">
      <strong><MathText text={String(block.content.question || '')} /></strong>
      {legacyOpts.map((o, idx) => (
        <button
          key={o.id || idx}
          type="button"
          className="t-option"
          disabled={busy}
          aria-pressed={result?.optionId === o.id}
          data-result={result && result.optionId === o.id ? (result.correct ? 'correct' : 'wrong') : undefined}
          onClick={() => o.id && choose(o.id)}
        >
          <MathText text={o.text || ''} />
        </button>
      ))}
      {result && (
        <span
          role="status"
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: result.correct ? 'var(--status-success)' : 'var(--status-danger)',
          }}
        >
          {result.correct ? '✓ ' : '✗ '}
          <MathText text={result.feedback} />
        </span>
      )}
    </div>
  );
};

const StandaloneQuizBlockView: React.FC<{ block: LessonBlock; ctx: RenderCtx }> = ({ block, ctx }) => {
  const c = block.content || {};
  const questions: QuestionSpec[] = Array.isArray(c.questions) ? c.questions : [];
  const initialState = ctx.quizStates?.[block.id];

  const [responses, setResponses] = useState<Record<string, Record<string, unknown>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<QuizSubmitResult | null>(null);
  const [attemptsUsed, setAttemptsUsed] = useState<number>(initialState?.attempts_used || 0);

  const maxAttempts = Number(c.max_attempts ?? 3);
  const passScorePct = Number(c.pass_score_pct ?? 60);
  const quizKind = (c.quiz_kind as QuizKind) || 'QUICK_CHECK';
  const hasPriorLock = Boolean(initialState && !initialState.can_retry && initialState.attempts_used > 0);
  const canRetry = result ? result.can_retry : initialState ? initialState.can_retry : true;
  const passed = result ? result.passed : Boolean(initialState?.passed);
  const quizLocked = Boolean((result && !result.can_retry) || (!result && hasPriorLock));

  const setQuestionResp = (qKey: string, val: Record<string, unknown>) => {
    setResponses((prev) => ({ ...prev, [qKey]: val }));
    if (result?.can_retry) setResult(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i];
      const qKey = q.id || `q_${i + 1}`;
      const r = responses[qKey] || {};
      const rq = toStudentRenderQuestion({ ...q, id: qKey });
      if (!isStudentResponseFilled(r, rq)) {
        setErrorMsg(`Vui lòng hoàn thành câu trả lời cho câu ${i + 1}.`);
        return;
      }
    }

    const nextAtt = attemptsUsed + 1;

    if (ctx.previewMode || !ctx.onSubmitQuizBlock) {
      let earned = 0;
      let total = 0;
      const items = questions.map((q, idx) => {
        const qKey = q.id || `q_${idx + 1}`;
        const mem = gradeQuestionInMemory(q, responses[qKey] || {}, {
          attemptNumber: nextAtt,
          maxAttempts,
          isRequired: Boolean(c.is_required),
          allowSkip: !c.is_required,
          showAnswer: c.show_answer_after_submit !== false,
          showExplanation: c.show_explanation !== false,
        });
        earned += mem.earned_points || 0;
        total += mem.max_points || 1;
        return {
          question_id: qKey,
          is_correct: mem.is_correct,
          grading_status: 'GRADED',
          earned_points: mem.earned_points || 0,
          max_points: mem.max_points || 1,
          feedback: mem.feedback,
          explanation: mem.explanation,
          correct_answer: mem.correct_answer,
        };
      });
      const pct = total > 0 ? Math.round((earned / total) * 100) : 100;
      const isPassed = pct >= passScorePct;
      const allowMore = !isPassed && (maxAttempts === 0 || nextAtt < maxAttempts);
      setAttemptsUsed(nextAtt);
      setResult({
        deduplicated: false,
        submission_id: `preview_${nextAtt}`,
        attempt_number: nextAtt,
        is_correct: isPassed,
        earned_points: earned,
        max_points: total,
        score_pct: pct,
        pass_score_pct: passScorePct,
        passed: isPassed,
        max_attempts: maxAttempts,
        can_retry: allowMore,
        items,
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await ctx.onSubmitQuizBlock(block.id, {
        idempotency_key: `quiz:${block.id}:att:${nextAtt}`,
        responses,
      });
      setAttemptsUsed(res.attempt_number || nextAtt);
      setResult(res);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Không nộp được bài kiểm tra. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="ls-standalone-quiz" onSubmit={handleSubmit}>
      <div className="ls-standalone-quiz__head">
        <div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
            <Tone tone="info">{QUIZ_KIND_LABELS[quizKind] || 'Bài kiểm tra'}</Tone>
            {c.is_required && <Tone tone="warning">Bắt buộc đạt {passScorePct}%</Tone>}
            {passed && <Tone tone="success">✓ Đã đạt yêu cầu</Tone>}
            {!passed && quizLocked && <Tone tone="neutral">Đã hết lượt làm bài</Tone>}
          </div>
          <h3 style={{ margin: 0, fontSize: 18 }}>{c.title || 'Bài kiểm tra kiến thức'}</h3>
          {c.description && (
            <p className="t-sub" style={{ margin: '4px 0 0' }}>
              <MathText text={c.description} />
            </p>
          )}
        </div>
        <span className="t-sub tabular-nums">
          {questions.length} câu · Lượt làm: {attemptsUsed}/{maxAttempts === 0 ? '∞' : maxAttempts}
        </span>
      </div>

      {questions.map((q, qi) => {
        const qKey = q.id || `q_${qi + 1}`;
        const r = responses[qKey] || {};
        const itemRes = result?.items.find((it) => it.question_id === qKey);
        const locked = quizLocked;

        const rq = toStudentRenderQuestion({ ...q, id: qKey });

        return (
          <div key={qKey} className="ls-quiz-qcard">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <strong>Câu {qi + 1}.</strong>
              <span className="t-sub tabular-nums">{q.points || 1} đ</span>
            </div>

            <StudentQuestionInputItem
              q={rq}
              value={r}
              namePrefix={`blk_${block.id}_${qKey}`}
              labelPrefix={`Câu ${qi + 1}`}
              disabled={submitting || locked}
              onChange={(nextVal) => setQuestionResp(qKey, nextVal)}
            />

            {itemRes && (
              <div className={`ls-quiz-feedback ${itemRes.is_correct ? 'is-correct' : 'is-wrong'}`}>
                <strong>{itemRes.is_correct ? '✓ Chính xác' : '✗ Chưa chính xác'}</strong>
                <span><MathText text={itemRes.feedback} allowBareLatex /></span>
                {!itemRes.is_correct && itemRes.correct_answer && (() => {
                  const ca = itemRes.correct_answer as {
                    accepted_texts?: string[];
                    sample_answer?: string;
                    correct_option_ids?: string[];
                  };
                  const ansTxt =
                    Array.isArray(ca.accepted_texts) && ca.accepted_texts.length > 0
                      ? ca.accepted_texts.join(' / ')
                      : ca.sample_answer || '';
                  return ansTxt ? (
                    <span className="t-small" style={{ display: 'block', marginTop: 4 }}>
                      Đáp án đúng: <MathText text={ansTxt} allowBareLatex />
                    </span>
                  ) : null;
                })()}
                {itemRes.explanation && (
                  <span className="t-sub" style={{ display: 'block', marginTop: 4 }}>
                    Giải thích: <MathText text={itemRes.explanation} allowBareLatex />
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })}

      {errorMsg && (
        <p className="t-field__error" role="alert">
          {errorMsg}
        </p>
      )}

      {result && (
        <div className={`ls-quiz-feedback ${result.passed ? 'is-correct' : 'is-wrong'}`} role="status">
          <strong className="tabular-nums">
            Kết quả: {result.earned_points}/{result.max_points} điểm ({result.score_pct}%) —{' '}
            {result.passed ? 'Đạt yêu cầu!' : `Cần tối thiểu ${result.pass_score_pct}%`}
          </strong>
        </div>
      )}

      <div className="t-actions" style={{ justifyContent: 'flex-end' }}>
        {!quizLocked && canRetry && (
          <Btn type="submit" variant="primary" loading={submitting}>
            {result || attemptsUsed > 0 ? 'Làm lại bài kiểm tra' : 'Nộp bài kiểm tra'}
          </Btn>
        )}
      </div>
    </form>
  );
};

const TabsBlockView: React.FC<{
  title?: string;
  tabs: TabBlockItem[];
  ctx: RenderCtx;
}> = ({ title, tabs, ctx }) => {
  const [activeIdx, setActiveIdx] = useState(0);
  if (!Array.isArray(tabs) || tabs.length === 0) return null;
  const safeIdx = Math.min(activeIdx, tabs.length - 1);
  const current = tabs[safeIdx];
  return (
    <div className="ls-tabs-block">
      {title && <strong className="ls-tabs-block__title">{title}</strong>}
      <div className="t-tabs" role="tablist" aria-label={title || 'Các phiên bản nội dung'}>
        {tabs.map((t, i) => (
          <button
            key={t.id || i}
            type="button"
            role="tab"
            className="t-tab"
            aria-selected={safeIdx === i}
            onClick={() => setActiveIdx(i)}
          >
            {t.label || `Tab ${i + 1}`}
          </button>
        ))}
      </div>
      <div className="ls-tabs-block__panel" role="tabpanel">
        {current.content_type === 'code' ? (
          <pre className="t-code" style={{ margin: 0 }}>
            {current.language && (
              <span className="t-sub" style={{ display: 'block', marginBottom: 6, fontFamily: 'var(--font-sans)' }}>
                {current.language}
              </span>
            )}
            <code>{current.content}</code>
          </pre>
        ) : (
          <div style={{ whiteSpace: 'pre-wrap' }}>
            <WikiAnnotatedText text={current.content} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
          </div>
        )}
      </div>
    </div>
  );
};

const WorkedExampleBlockView: React.FC<{
  title?: string;
  problem?: string;
  buttonLabel?: string;
  hideLabel?: string;
  finalAnswer?: string;
  steps: Array<{ title?: string; explanation?: string }>;
  ctx: RenderCtx;
}> = ({ title, problem, buttonLabel, hideLabel, finalAnswer, steps, ctx }) => {
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="ls-worked-example">
      <div className="ls-worked-example__head">
        <Tone tone="info">{title || 'Ví dụ có lời giải'}</Tone>
      </div>
      <div className="ls-worked-example__problem">
        <WikiAnnotatedText text={problem} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
      </div>
      <div className="ls-worked-example__actions">
        <Btn small variant={revealed ? 'secondary' : 'primary'} onClick={() => setRevealed((v) => !v)}>
          {revealed ? hideLabel || 'Ẩn lời giải' : buttonLabel || 'Xem lời giải'}
        </Btn>
      </div>
      {revealed && (
        <div className="ls-worked-example__solution">
          {steps.length > 0 && (
            <ol className="ls-worked-example__steps">
              {steps.map((s, i) => (
                <li key={i}>
                  <strong><MathText text={s.title || `Bước ${i + 1}`} /></strong>
                  {s.explanation && (
                    <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>
                      <WikiAnnotatedText text={s.explanation} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
          {finalAnswer && (
            <div className="ls-worked-example__answer">
              <strong>Kết luận / Đáp án: </strong>
              <WikiAnnotatedText text={finalAnswer} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const AssignmentSubmitAction: React.FC<{ blockId: string; onOpen: (blockId: string) => Promise<void> }> = ({
  blockId,
  onOpen,
}) => {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const handleClick = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onOpen(blockId);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Không mở được trang nộp bài.');
      setBusy(false);
    }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
      <Btn small variant="primary" loading={busy} onClick={() => void handleClick()}>
        Nộp bài
      </Btn>
      {err && <span className="t-small" style={{ color: 'var(--status-danger)' }} role="alert">{err}</span>}
    </div>
  );
};

const renderCoreBlock = (block: LessonBlock, ctx: RenderCtx): React.ReactNode => {
  const c = block.content || {};
  switch (block.block_type) {
    case 'heading': {
      const headingContent = (
        <WikiAnnotatedText text={c.text} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
      );
      return c.level === 3 ? <h3>{headingContent}</h3> : <h2>{headingContent}</h2>;
    }
    case 'paragraph':
      return (
        <p style={{ whiteSpace: 'pre-wrap' }}>
          <WikiAnnotatedText text={c.text} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
        </p>
      );
    case 'youtube': {
      const blockMarkers = (ctx.videoMarkers || []).filter((m) => m.block_id === block.id);
      if (blockMarkers.length > 0 || ctx.onSaveVideoProgress || ctx.previewMode) {
        return (
          <InteractiveVideoPlayer
            blockId={block.id}
            sourceType="YOUTUBE"
            videoId={c.video_id}
            title={c.title}
            description={c.description}
            startSeconds={c.start_seconds || 0}
            markers={blockMarkers}
            initialProgress={ctx.videoProgress?.[block.id]}
            mode={ctx.previewMode ? 'PREVIEW' : 'LEARNER'}
            onSaveProgress={ctx.onSaveVideoProgress}
            onSubmitMarker={ctx.onSubmitVideoMarker}
          />
        );
      }
      return (
        <YouTubeEmbed
          videoId={c.video_id || ''}
          title={c.title}
          description={c.description}
          startSeconds={c.start_seconds}
        />
      );
    }
    case 'video': {
      const sourceType = (c.source_type || 'YOUTUBE') as 'UPLOAD' | 'YOUTUBE' | 'DIRECT_URL';
      const res = c.resource_id ? ctx.resources?.[c.resource_id] : undefined;
      const streamUrl = c.stream_url || res?.stream_url || null;
      const blockMarkers = (ctx.videoMarkers || []).filter((m) => m.block_id === block.id);
      return (
        <InteractiveVideoPlayer
          blockId={block.id}
          sourceType={sourceType}
          streamUrl={streamUrl}
          videoId={c.video_id}
          directUrl={c.direct_url}
          thumbnailUrl={c.thumbnail_url || res?.thumbnail_url}
          title={c.title || res?.title}
          description={c.description}
          startSeconds={c.start_seconds || 0}
          fallbackDuration={Number(c.duration_seconds || res?.duration_seconds || 0)}
          allowSeekingAhead={c.allow_seeking_ahead !== false}
          markers={blockMarkers}
          initialProgress={ctx.videoProgress?.[block.id]}
          mode={ctx.previewMode ? 'PREVIEW' : 'LEARNER'}
          onSaveProgress={ctx.onSaveVideoProgress}
          onSubmitMarker={ctx.onSubmitVideoMarker}
        />
      );
    }
    case 'pdf': {
      const res = c.resource_id ? ctx.resources?.[c.resource_id] : undefined;
      const docUrl = c.stream_url || res?.stream_url || null;
      const allowDownload = c.allow_download !== false;
      const fileName = String(res?.file_name || '');
      const docTitle = c.title || res?.title || 'Tài liệu';
      return (
        <div className="ls-pdf-viewer">
          <div className="ls-pdf-viewer__head">
            <div>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <IconFile size={16} /> {docTitle}
              </strong>
              {fileName && !/\.pdf$/i.test(fileName) && (
                <span className="t-sub" style={{ display: 'block' }}>{fileName}</span>
              )}
              {c.description && <span className="t-sub" style={{ display: 'block' }}>{c.description}</span>}
            </div>
            {allowDownload && ctx.onDownload && c.resource_id && (
              <Btn small onClick={() => c.resource_id && ctx.onDownload!(c.resource_id)}>
                Tải xuống
              </Btn>
            )}
          </div>
          {docUrl ? (
            <DocumentInlineViewer
              url={docUrl}
              fileName={res?.file_name}
              mimeType={res?.mime_type}
              resourceType={res?.resource_type}
              title={docTitle}
              allowDownload={allowDownload}
            />
          ) : (
            <div className="t-sub" style={{ padding: '16px' }}>
              Tài liệu đã sẵn sàng trong kho học liệu khóa học.
            </div>
          )}
        </div>
      );
    }
    case 'image':
      return (
        <figure>
          <SmartImage
            src={c.url}
            alt={c.alt || ''}
            style={{ maxWidth: '100%', height: 'auto', borderRadius: 'var(--radius-md)', display: 'block' }}
            fallback={
              <div className="t-img-fallback-box" role="img" aria-label={c.alt || 'Hình ảnh minh họa'}>
                <span>{c.alt ? `Hình minh họa: ${c.alt}` : 'Không tải được hình ảnh từ đường dẫn đã gắn.'}</span>
              </div>
            }
          />
          {c.caption && (
            <figcaption>
              <WikiAnnotatedText text={c.caption} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
            </figcaption>
          )}
        </figure>
      );
    case 'file': {
      const r = c.resource_id ? ctx.resources?.[c.resource_id] : undefined;
      const available = r ? r.available !== false : true;
      return (
        <div className="t-file">
          <span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconFile size={16} /> <strong>{c.title || r?.title || 'Tài liệu đính kèm'}</strong>
            </span>
            {r?.file_name && <span className="t-sub" style={{ display: 'block' }}>{r.file_name}</span>}
            {c.description && <span className="t-sub" style={{ display: 'block' }}>{c.description}</span>}
          </span>
          {ctx.onDownload && available && c.resource_id ? (
            <button type="button" className="t-btn t-btn--small" onClick={() => c.resource_id && ctx.onDownload!(c.resource_id)}>
              Tải xuống
            </button>
          ) : (
            <span className="t-sub">{available ? 'Sẵn sàng tải xuống' : 'Tài liệu đã bị gỡ'}</span>
          )}
        </div>
      );
    }
    case 'table':
      return (
        <div className="t-table-wrap">
          <table className="t-table">
            {c.has_header && c.rows?.[0] && (
              <thead>
                <tr>
                  {c.rows[0].map((cell: string, i: number) => (
                    <th key={i}><MathText text={cell} /></th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {(c.has_header ? (c.rows || []).slice(1) : c.rows || []).map((row: string[], ri: number) => (
                <tr key={ri}>
                  {row.map((cell, i) => (
                    <td key={i}>
                      <WikiAnnotatedText text={cell} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'math':
      return (
        <div className="t-math" aria-label="Công thức toán học">
          <LatexFormula
            latex={String(c.latex || '')}
            displayMode={typeof c.display === 'boolean' ? c.display : true}
            stripDelimiters
          />
        </div>
      );
    case 'code':
    case 'code_block':
      return (
        <pre aria-label={`Mã nguồn ${c.language || ''}`}>
          <code>{c.code}</code>
        </pre>
      );
    case 'quote':
      return (
        <blockquote>
          <WikiAnnotatedText text={c.text} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
          {c.cite && (
            <span className="t-sub" style={{ display: 'block', marginTop: 4 }}>
              — <MathText text={c.cite} />
            </span>
          )}
        </blockquote>
      );
    case 'callout':
      return (
        <div className="t-callout">
          <strong>
            <MathText text={c.title || (c.variant ? CALLOUT_TITLES[c.variant] : undefined) || 'Lưu ý'} />
          </strong>
          <span style={{ whiteSpace: 'pre-wrap' }}>
            <WikiAnnotatedText text={c.text} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
          </span>
        </div>
      );
    case 'link':
      return (
        <div className="ls-link-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <IconLink size={15} />{' '}
            <a href={c.url} target="_blank" rel="noopener noreferrer nofollow">
              <strong>{c.label || c.url}</strong>
            </a>
            {c.description && (
              <span className="t-sub" style={{ display: 'block', marginTop: 4 }}>
                {c.description}
              </span>
            )}
          </div>
          <a
            className="t-btn t-btn--small"
            href={c.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
          >
            Mở liên kết ↗
          </a>
        </div>
      );
    case 'quiz':
      return <StandaloneQuizBlockView block={block} ctx={ctx} />;
    case 'review_question':
    case 'inline_mcq':
      return <LegacyQuestion block={block} ctx={ctx} />;
    case 'assignment':
    case 'assignment_link':
      return (
        <div className="ls-assignment-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconClipboard size={16} /> Bài tập: <MathText text={c.title} />
            </strong>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {c.max_score && (
                <Tone tone="info">
                  <span className="tabular-nums">Thang điểm {c.max_score}</span>
                </Tone>
              )}
              {c.submission_type && (
                <Tone tone="neutral">{SUBMISSION_TYPE_LABELS[c.submission_type] || 'Bài nộp trực tuyến'}</Tone>
              )}
            </div>
          </div>
          {c.description && (
            <p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>
              <WikiAnnotatedText text={c.description} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
            </p>
          )}
          {c.instructions && (
            <div className="t-sub" style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>
              <strong>Hướng dẫn nộp bài:</strong>{' '}
              <WikiAnnotatedText text={c.instructions} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, flexWrap: 'wrap', gap: 8 }}>
            {c.due_at ? (
              <span className="t-sub tabular-nums">Hạn nộp: {c.due_at}</span>
            ) : (
              <span className="t-sub">
                {ctx.onOpenAssignmentBlock && !ctx.previewMode
                  ? 'Nhấn "Nộp bài" để đính kèm tệp hoặc nhập bài làm trực tiếp trên hệ thống'
                  : 'Nộp theo hướng dẫn của giảng viên phụ trách lớp'}
              </span>
            )}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {c.url && (
                <a className="t-btn t-btn--small t-btn--secondary" href={c.url} target="_blank" rel="noopener noreferrer nofollow">
                  Mở liên kết ngoài ↗
                </a>
              )}
              {ctx.onOpenAssignmentBlock && !ctx.previewMode && (
                <AssignmentSubmitAction blockId={block.id} onOpen={ctx.onOpenAssignmentBlock} />
              )}
            </div>
          </div>
        </div>
      );
    case 'embed':
      return (
        <figure className="ls-embed-box">
          <div className="ls-embed-box__head">
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconPuzzle size={16} /> {c.title || 'Học liệu tương tác'}
            </strong>
            {c.provider && <Tone tone="info">{c.provider}</Tone>}
          </div>
          <iframe
            src={c.embed_url}
            title={c.title || 'Nội dung nhúng tương tác'}
            style={{ width: '100%', height: Number(c.height) || 420, border: 0, display: 'block' }}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation"
          />
          {c.caption && <figcaption style={{ padding: '8px 16px' }}>{c.caption}</figcaption>}
        </figure>
      );
    case 'divider': {
      const style = c.style === 'dashed' || c.style === 'dotted' ? c.style : 'solid';
      return (
        <div className={`ls-divider-block ls-divider-block--${style}`} role="separator">
          {c.label && <span>{c.label}</span>}
        </div>
      );
    }
    case 'tabs':
      return <TabsBlockView title={c.title} tabs={Array.isArray(c.tabs) ? c.tabs : []} ctx={ctx} />;
    case 'audio': {
      const res = c.resource_id ? ctx.resources?.[c.resource_id] : undefined;
      const src = c.source_type === 'URL' ? c.url || '' : c.stream_url || res?.stream_url || '';
      return (
        <figure className="ls-audio-card">
          <div className="ls-audio-card__head">
            <span className="ls-audio-card__icon" aria-hidden="true">
              <IconAudio size={16} />
            </span>
            <strong>{c.title || res?.title || 'Đoạn âm thanh'}</strong>
          </div>
          {src ? (
            <audio controls preload="metadata" src={src} style={{ width: '100%' }}>
              Trình duyệt không hỗ trợ phát âm thanh.
            </audio>
          ) : (
            <div className="t-sub" style={{ margin: 0 }}>Chưa gắn nguồn âm thanh khả dụng.</div>
          )}
          {c.caption && <figcaption className="t-sub" style={{ margin: 0 }}>{c.caption}</figcaption>}
          {c.transcript && (
            <details className="ls-audio-card__transcript">
              <summary>Xem bản ghi lời (Transcript)</summary>
              <div style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>
                <WikiAnnotatedText text={c.transcript} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
              </div>
            </details>
          )}
        </figure>
      );
    }
    case 'worked_example':
      return (
        <WorkedExampleBlockView
          title={c.title}
          problem={c.problem}
          buttonLabel={c.button_label}
          hideLabel={c.hide_label}
          finalAnswer={c.final_answer}
          steps={Array.isArray(c.steps) ? c.steps : []}
          ctx={ctx}
        />
      );
    case 'shared_block': {
      const master = c.resolved;
      if (!master || master.missing) {
        return (
          <div className="t-notice">
            {master?.title || c.title || 'Block dùng chung chưa được cấu hình hoặc đã bị xóa.'}
          </div>
        );
      }
      return (
        <div className="ls-shared-block-view">
          {ctx.previewMode && (
            <div className="ls-shared-block-view__meta">
              <Tone tone="info">Block dùng chung · v{master.version}</Tone>
              <strong>{master.title}</strong>
            </div>
          )}
          {master.content_format === 'CODE' ? (
            <pre className="t-code" style={{ margin: 0 }}>
              {master.code_language && (
                <span className="t-sub" style={{ display: 'block', marginBottom: 6, fontFamily: 'var(--font-sans)' }}>
                  {master.code_language}
                </span>
              )}
              <code>{master.body}</code>
            </pre>
          ) : master.content_format === 'CALLOUT' ? (
            <div className="t-callout">
              <strong>{master.title}</strong>
              <div style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>
                <WikiAnnotatedText text={master.body} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
              </div>
            </div>
          ) : (
            <div style={{ whiteSpace: 'pre-wrap' }}>
              <WikiAnnotatedText text={master.body} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
            </div>
          )}
        </div>
      );
    }
    case 'collapsible':
      return (
        <details className="ls-readmore-block" open={Boolean(c.default_open)}>
          <summary className="ls-readmore-block__summary">
            <IconChevronDown size={16} className="ls-readmore-block__chev" />
            <span>{c.title || 'Đọc thêm'}</span>
          </summary>
          <div className="ls-readmore-block__body">
            <WikiAnnotatedText text={c.body} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
          </div>
        </details>
      );
    case 'step_by_step_solution':
      return (
        <div className="t-callout">
          <strong>
            <WikiAnnotatedText text={c.problem} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
          </strong>
          <ol style={{ margin: '8px 0 0', paddingLeft: 20 }}>
            {(Array.isArray(c.steps) ? (c.steps as Array<{ title?: string; explanation?: string }>) : []).map((s, i) => (
              <li key={i}>
                <strong><MathText text={s.title} />:</strong>{' '}
                <WikiAnnotatedText text={s.explanation} wikiPages={ctx.wikiPages} onOpenWiki={ctx.onOpenWikiPage} />
              </li>
            ))}
          </ol>
        </div>
      );
    default:
      return null;
  }
};

export const BlockView: React.FC<{ block: LessonBlock; ctx?: RenderCtx }> = ({ block, ctx = {} }) => {
  const c = block.content || {};
  const displayCfg: BlockDisplayConfig | undefined =
    typeof c.display === 'object' && c.display !== null ? (c.display as BlockDisplayConfig) : undefined;

  const visibility = displayCfg?.visibility || (displayCfg?.hidden ? 'HIDDEN' : 'ALL');
  if (visibility === 'HIDDEN') return null;
  const effectiveViewer = ctx.viewerRole || (ctx.previewMode ? 'INSTRUCTOR' : 'STUDENT');
  if (visibility === 'INSTRUCTOR_ONLY' && effectiveViewer === 'STUDENT') return null;
  if (visibility === 'STUDENT_ONLY' && effectiveViewer === 'INSTRUCTOR' && !ctx.previewMode) return null;

  const core = renderCoreBlock(block, ctx);
  if (!core) return null;

  const width = displayCfg?.width || 'FULL';
  const align = displayCfg?.align || 'LEFT';
  const spacing = displayCfg?.spacing || 'NORMAL';
  const border = displayCfg?.border || (displayCfg?.highlight ? 'HIGHLIGHT' : 'NONE');
  const isCollapsible = Boolean(displayCfg?.default_collapsed || displayCfg?.collapsible);

  const wrapClasses = [
    'ls-display-wrap',
    `ls-display-width--${width.toLowerCase()}`,
    `ls-display-align--${align.toLowerCase()}`,
    `ls-display-spacing--${spacing.toLowerCase()}`,
    `ls-display-border--${border.toLowerCase()}`,
  ].join(' ');

  const badges = (
    <>
      {block.origin === 'CLASS_CUSTOM' && <Tone tone="info">Nội dung bổ sung riêng cho lớp</Tone>}
      {ctx.previewMode && visibility === 'INSTRUCTOR_ONLY' && <Tone tone="warning">Chỉ giảng viên</Tone>}
      {ctx.previewMode && visibility === 'STUDENT_ONLY' && <Tone tone="info">Chỉ học viên</Tone>}
    </>
  );
  const hasTopBadges =
    block.origin === 'CLASS_CUSTOM' ||
    (ctx.previewMode && (visibility === 'INSTRUCTOR_ONLY' || visibility === 'STUDENT_ONLY'));

  if (isCollapsible) {
    return (
      <div className={wrapClasses}>
        <details
          className={`ls-collapsible-block ${border === 'HIGHLIGHT' ? 'is-highlight' : ''}`}
          open={!displayCfg?.default_collapsed}
        >
          <summary className="ls-collapsible-block__summary">
            <span>{c.title || c.label || c.text?.slice(0, 60) || 'Nhấn để mở rộng nội dung'}</span>
            {hasTopBadges && <span style={{ display: 'inline-flex', gap: 6 }}>{badges}</span>}
          </summary>
          <div className="ls-collapsible-block__body">{core}</div>
        </details>
      </div>
    );
  }

  return (
    <div className={wrapClasses}>
      {hasTopBadges && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>{badges}</div>
      )}
      {core}
    </div>
  );
};

export const BlockList: React.FC<{ blocks: LessonBlock[]; ctx?: RenderCtx }> = ({ blocks, ctx }) => (
  <WikiReaderProvider wikiPages={ctx?.wikiPages} onOpenWikiPage={ctx?.onOpenWikiPage}>
    <div className="t-reading">
      {blocks.map((b) => (
        <BlockView key={b.id} block={b} ctx={ctx} />
      ))}
    </div>
  </WikiReaderProvider>
);
