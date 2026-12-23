import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { extractImageUrlCandidates } from '../../../../shared/imageUrl.mjs';
import { buildYouTubeWatchUrl } from '../../../../shared/youtube.mjs';
import {
  MarkerBehavior,
  MarkerSubmitResult,
  QuestionSpec,
  QuestionType,
  StudentVideoMarker,
  VideoQuizMarker,
  VideoWatchProgress,
} from '../api';
import { Btn, Tone, UiSelect } from '../ui';
import { LatexInputControl, MathText } from '../components/LatexSupport';
import {
  IconCheck,
  IconPause,
  IconPlay,
  IconRotateCcw,
  IconVolume2,
  IconVolumeX,
  IconX,
} from './StudioIcons';
import {
  Html5VideoAdapter,
  VideoPlaybackState,
  VideoPlayerAdapter,
  YouTubeIframeAdapter,
  formatTimestamp,
  gradeQuestionInMemory,
} from './videoAdapter';

export type UnifiedVideoMarker = {
  id: string;
  block_id: string;
  origin?: 'INHERITED' | 'CLASS_CUSTOM';
  timestamp_sec: number;
  sort_order?: number;
  behavior: MarkerBehavior;
  title: string;
  info_body?: string;
  is_required: boolean;
  allow_skip: boolean;
  max_attempts: number;
  allow_review: boolean;
  show_answer_after_submit?: boolean;
  show_explanation?: boolean;
  question: {
    id?: string;
    question_id?: string | null;
    question_type: QuestionType;
    prompt: string;
    points?: number;
    options?: Array<{ id: string; text: string; is_correct?: boolean; feedback?: string }>;
    answer_key?: QuestionSpec['answer_key'];
    explanation?: string;
    correct_feedback?: string;
    wrong_feedback?: string;
  } | null;
  learner_state?: StudentVideoMarker['learner_state'];
};

export interface InteractiveVideoPlayerProps {
  blockId: string;
  sourceType: 'UPLOAD' | 'YOUTUBE' | 'DIRECT_URL';
  streamUrl?: string | null;
  videoId?: string;
  directUrl?: string;
  thumbnailUrl?: string;
  title?: string;
  description?: string;
  startSeconds?: number;
  fallbackDuration?: number;
  allowSeekingAhead?: boolean;
  markers?: Array<StudentVideoMarker | VideoQuizMarker>;
  initialProgress?: VideoWatchProgress;
  mode: 'LEARNER' | 'PREVIEW' | 'AUTHOR';
  onSaveProgress?: (payload: {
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
  onSubmitMarker?: (
    markerId: string,
    payload: { idempotency_key: string; response: Record<string, unknown> }
  ) => Promise<MarkerSubmitResult>;
  onAdapterReady?: (adapter: VideoPlayerAdapter | null) => void;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
}

const INITIAL_PLAYBACK_STATE: VideoPlaybackState = {
  ready: false,
  playing: false,
  ended: false,
  currentTime: 0,
  duration: 0,
  playbackRate: 1,
  volume: 1,
  muted: false,
  error: null,
};

type LocalMarkerRuntime = {
  completed: boolean;
  attemptsUsed: number;
  isCorrect: boolean;
  canRetry: boolean;
  lastFeedback: string;
  explanation?: string;
};

type QueuedWatchEvent = {
  idempotency_key: string;
  start_sec: number;
  end_sec: number;
  playback_rate: number;
  is_visible: boolean;
};

function mergeWatchedIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  const valid = intervals
    .map(([s, e]): [number, number] => [Math.max(0, Math.round(s * 10) / 10), Math.max(0, Math.round(e * 10) / 10)])
    .filter(([s, e]) => e > s + 0.05)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: Array<[number, number]> = [];
  for (const [s, e] of valid) {
    if (!out.length || s > out[out.length - 1][1] + 0.35) out.push([s, e]);
    else out[out.length - 1][1] = Math.max(out[out.length - 1][1], e);
  }
  return out;
}

function sumWatchedIntervals(intervals: Array<[number, number]>): number {
  return intervals.reduce((acc, [s, e]) => acc + Math.max(0, e - s), 0);
}

function readOfflineVideoQueue(key: string): QueuedWatchEvent[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOfflineVideoQueue(key: string, events: QueuedWatchEvent[]): void {
  try {
    if (!events.length) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(events.slice(-200)));
  } catch {
    // ignore storage quota errors
  }
}

export const InteractiveVideoPlayer: React.FC<InteractiveVideoPlayerProps> = ({
  blockId,
  sourceType,
  streamUrl,
  videoId,
  directUrl,
  thumbnailUrl,
  title,
  description,
  startSeconds = 0,
  fallbackDuration = 0,
  allowSeekingAhead = true,
  markers = [],
  initialProgress,
  mode,
  onSaveProgress,
  onSubmitMarker,
  onAdapterReady,
  onTimeUpdate,
}) => {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<VideoPlayerAdapter | null>(null);

  const [pb, setPb] = useState<VideoPlaybackState>({
    ...INITIAL_PLAYBACK_STATE,
    duration: fallbackDuration || initialProgress?.duration_sec || 0,
  });
  const [resolvedHtml5Src, setResolvedHtml5Src] = useState<string>(() => {
    if (sourceType === 'UPLOAD') return streamUrl || '';
    if (sourceType === 'DIRECT_URL') return directUrl || '';
    return '';
  });
  const triedFallbackOriginRef = useRef(false);

  // Resume state
  const resumedOnceRef = useRef(false);
  const [resumeBannerSec, setResumeBannerSec] = useState<number | null>(
    mode === 'LEARNER' && (initialProgress?.last_position_sec || 0) >= 5
      ? Math.floor(initialProgress!.last_position_sec)
      : null
  );

  const strictSeekBlocked =
    mode === 'LEARNER' && (!allowSeekingAhead || initialProgress?.strict_mode !== false);
  const queueStorageKey = `lmsplus_strict_vid_queue_${blockId}`;

  // Watch progress accumulators & STRICT interval union tracking
  const initialIntervals = mergeWatchedIntervals(
    Array.isArray(initialProgress?.watched_intervals) ? initialProgress!.watched_intervals : []
  );
  const watchedIntervalsRef = useRef<Array<[number, number]>>(initialIntervals);
  const [watchedIntervals, setWatchedIntervals] = useState<Array<[number, number]>>(initialIntervals);
  const [uniqueWatchedSec, setUniqueWatchedSec] = useState<number>(
    initialProgress?.unique_watched_sec ??
      initialProgress?.watched_seconds ??
      sumWatchedIntervals(initialIntervals)
  );
  const pendingEventsRef = useRef<QueuedWatchEvent[]>(
    mode === 'LEARNER' && typeof window !== 'undefined' ? readOfflineVideoQueue(queueStorageKey) : []
  );
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const eventSeqRef = useRef<number>(0);
  const watchedSecondsRef = useRef<number>(
    initialProgress?.unique_watched_sec ?? initialProgress?.watched_seconds ?? 0
  );
  const maxAllowedPosRef = useRef<number>(
    Math.max(
      startSeconds || 0,
      initialProgress?.max_contiguous_watched_sec || 0,
      initialProgress?.max_watched_sec || 0,
      initialProgress?.last_position_sec || 0
    )
  );
  const lastTickTimeRef = useRef<number>(startSeconds || 0);
  const lastSavedAtMsRef = useRef<number>(0);
  const saveInFlightRef = useRef<boolean>(false);
  const onSaveProgressRef = useRef(onSaveProgress);
  onSaveProgressRef.current = onSaveProgress;
  const lastSyncedSnapshotRef = useRef<{ blockId: string; pos: number; watched: number }>({
    blockId,
    pos: Math.max(0, Math.round((initialProgress?.last_position_sec || 0) * 10) / 10),
    watched: Math.round(initialProgress?.unique_watched_sec ?? initialProgress?.watched_seconds ?? 0),
  });
  const pbRef = useRef<VideoPlaybackState>(pb);
  pbRef.current = pb;

  useEffect(() => {
    const merged = mergeWatchedIntervals(
      Array.isArray(initialProgress?.watched_intervals) ? initialProgress!.watched_intervals : []
    );
    if (merged.length > watchedIntervalsRef.current.length) {
      watchedIntervalsRef.current = merged;
      setWatchedIntervals(merged);
    }
    const nextUnique =
      initialProgress?.unique_watched_sec ??
      initialProgress?.watched_seconds ??
      sumWatchedIntervals(watchedIntervalsRef.current);
    if (nextUnique > watchedSecondsRef.current) {
      watchedSecondsRef.current = nextUnique;
      setUniqueWatchedSec(nextUnique);
    }
    maxAllowedPosRef.current = Math.max(
      maxAllowedPosRef.current,
      initialProgress?.max_contiguous_watched_sec || 0,
      initialProgress?.max_watched_sec || 0,
      initialProgress?.last_position_sec || 0
    );
    if (lastSyncedSnapshotRef.current.blockId === blockId) {
      lastSyncedSnapshotRef.current = {
        blockId,
        pos: Math.max(
          lastSyncedSnapshotRef.current.pos,
          Math.max(0, Math.round((initialProgress?.last_position_sec || 0) * 10) / 10)
        ),
        watched: Math.max(lastSyncedSnapshotRef.current.watched, Math.round(nextUnique || 0)),
      };
    }
  }, [
    blockId,
    initialProgress?.watched_intervals,
    initialProgress?.unique_watched_sec,
    initialProgress?.watched_seconds,
    initialProgress?.max_contiguous_watched_sec,
    initialProgress?.max_watched_sec,
    initialProgress?.last_position_sec,
  ]);

  // Normalize markers sorted by timestamp & sort_order
  const unifiedMarkers = useMemo<UnifiedVideoMarker[]>(() => {
    const list = (markers || []).map((m): UnifiedVideoMarker => {
      const sm = m as StudentVideoMarker;
      const vm = m as VideoQuizMarker;
      return {
        id: m.id,
        block_id: m.block_id,
        origin: m.origin,
        timestamp_sec: Number(m.timestamp_sec || 0),
        sort_order: Number(m.sort_order ?? 0),
        behavior: m.behavior || 'PAUSE_AND_ASK',
        title: m.title || '',
        info_body: m.info_body || '',
        is_required: Boolean(m.is_required),
        allow_skip: Boolean(m.allow_skip),
        max_attempts: Number(m.max_attempts ?? 2),
        allow_review: m.allow_review !== false,
        show_answer_after_submit: vm.show_answer_after_submit !== false,
        show_explanation: vm.show_explanation !== false,
        question: m.question ? { ...m.question } : null,
        learner_state: sm.learner_state,
      };
    });
    return list.sort((a, b) => a.timestamp_sec - b.timestamp_sec || (a.sort_order || 0) - (b.sort_order || 0));
  }, [markers]);

  // Runtime completion map + session-handled set (tracks markers already paused in the current playback pass)
  const [runtimeMap, setRuntimeMap] = useState<Record<string, LocalMarkerRuntime>>({});
  const handledInSessionRef = useRef<Set<string>>(new Set());
  const continueGraceUntilRef = useRef<number>(0);
  const initialHandledSeededRef = useRef<boolean>(false);
  const prevCheckTimeRef = useRef<number>(startSeconds || 0);

  // Reset session-handled set ONLY when switching video block or player mode (never on progress saves!)
  useEffect(() => {
    handledInSessionRef.current.clear();
    initialHandledSeededRef.current = false;
    continueGraceUntilRef.current = 0;
    prevCheckTimeRef.current = startSeconds || 0;
    lastSyncedSnapshotRef.current = {
      blockId,
      pos: Math.max(0, Math.round((initialProgress?.last_position_sec || 0) * 10) / 10),
      watched: Math.round(initialProgress?.unique_watched_sec ?? initialProgress?.watched_seconds ?? 0),
    };
    saveInFlightRef.current = false;
  }, [blockId, videoId, mode, startSeconds]);

  useEffect(() => {
    setRuntimeMap((prevMap) => {
      const next: Record<string, LocalMarkerRuntime> = {};
      const resumePos = mode === 'LEARNER' ? Number(initialProgress?.last_position_sec || 0) : 0;
      unifiedMarkers.forEach((m) => {
        if (mode === 'LEARNER' && m.learner_state) {
          const prevLocal = prevMap[m.id];
          const serverDone = Boolean(m.learner_state.completed);
          const serverAttempts = Number(m.learner_state.attempts_used || 0);
          const useLocal = Boolean(prevLocal && prevLocal.attemptsUsed > serverAttempts);
          next[m.id] = useLocal
            ? prevLocal
            : {
                completed: serverDone || Boolean(prevLocal?.completed),
                attemptsUsed: Math.max(serverAttempts, prevLocal?.attemptsUsed || 0),
                isCorrect: Boolean(m.learner_state.is_correct) || Boolean(prevLocal?.isCorrect),
                canRetry: serverDone ? Boolean(m.learner_state.can_retry) : Boolean(m.learner_state.can_retry),
                lastFeedback: m.learner_state.last_feedback || prevLocal?.lastFeedback || '',
                explanation: prevLocal?.explanation,
              };
          if (
            !initialHandledSeededRef.current &&
            serverDone &&
            resumePos >= 3 &&
            resumePos > Number(m.timestamp_sec || 0) + 0.5
          ) {
            handledInSessionRef.current.add(m.id);
          }
        } else {
          next[m.id] = prevMap[m.id] || {
            completed: false,
            attemptsUsed: 0,
            isCorrect: false,
            canRetry: true,
            lastFeedback: '',
          };
        }
      });
      if (unifiedMarkers.length > 0) {
        initialHandledSeededRef.current = true;
      }
      return next;
    });
  }, [unifiedMarkers, mode, initialProgress?.last_position_sec]);

  // Active marker overlay & queue for closely spaced markers
  const [activeMarkerId, setActiveMarkerId] = useState<string | null>(null);
  const [reviewingOnly, setReviewingOnly] = useState(false);
  const markerQueueRef = useRef<string[]>([]);

  // Quiz form input states inside overlay
  const [singleChoiceId, setSingleChoiceId] = useState<string>('');
  const [multiChoiceIds, setMultiChoiceIds] = useState<string[]>([]);
  const [textAnswer, setTextAnswer] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<MarkerSubmitResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [seekNotice, setSeekNotice] = useState<string | null>(null);

  useEffect(() => {
    triedFallbackOriginRef.current = false;
    if (sourceType === 'UPLOAD') setResolvedHtml5Src(streamUrl || '');
    else if (sourceType === 'DIRECT_URL') setResolvedHtml5Src(directUrl || '');
    else setResolvedHtml5Src('');
  }, [sourceType, streamUrl, directUrl]);

  const effectiveDuration = pb.duration > 0 ? pb.duration : fallbackDuration || initialProgress?.duration_sec || 0;

  const getEffectiveMarkerTime = useCallback(
    (rawSec: number) => {
      if (effectiveDuration > 0 && rawSec > effectiveDuration) {
        return Math.max(0, Math.round((effectiveDuration - 0.5) * 10) / 10);
      }
      return Math.max(0, rawSec);
    },
    [effectiveDuration]
  );

  const resetOverlayInputs = useCallback((marker: UnifiedVideoMarker | undefined) => {
    setSingleChoiceId('');
    setMultiChoiceIds([]);
    setTextAnswer('');
    setSubmitResult(null);
    setSubmitError(null);
    if (marker?.learner_state?.last_response) {
      const lr = marker.learner_state.last_response;
      if (lr.selected_option_id) setSingleChoiceId(String(lr.selected_option_id));
      if (Array.isArray(lr.selected_option_ids)) setMultiChoiceIds(lr.selected_option_ids.map(String));
      if (typeof lr.text === 'string') setTextAnswer(lr.text);
    }
  }, []);

  const openMarkerOverlay = useCallback(
    (markerId: string, isReview = false) => {
      const m = unifiedMarkers.find((x) => x.id === markerId);
      if (!m) return;
      adapterRef.current?.pause();
      setActiveMarkerId(markerId);
      setReviewingOnly(isReview);
      resetOverlayInputs(m);
    },
    [unifiedMarkers, resetOverlayInputs]
  );

  const flushSaveProgress = useCallback(
    (currentTime: number, duration: number, force = false) => {
      const saveFn = onSaveProgressRef.current;
      if (mode !== 'LEARNER' || !saveFn) return;
      const now = Date.now();
      if (!force && now - lastSavedAtMsRef.current < 5000) return;

      const unsent = pendingEventsRef.current.filter((ev) => !inFlightKeysRef.current.has(ev.idempotency_key));
      const roundedPos = Math.max(0, Math.round(currentTime * 10) / 10);
      const roundedWatched = Math.round(watchedSecondsRef.current);

      // Ngăn gửi lặp request rỗng khi video chưa có thay đổi thực tế (paused / toggle UI sidebar)
      if (
        lastSyncedSnapshotRef.current.blockId === blockId &&
        unsent.length === 0 &&
        Math.abs(roundedPos - lastSyncedSnapshotRef.current.pos) < 0.5 &&
        roundedWatched <= lastSyncedSnapshotRef.current.watched
      ) {
        return;
      }

      if (saveInFlightRef.current && (!force || unsent.length === 0)) {
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        writeOfflineVideoQueue(queueStorageKey, pendingEventsRef.current);
        return;
      }

      lastSavedAtMsRef.current = now;
      saveInFlightRef.current = true;
      const dur = Math.max(1, Math.round(duration || fallbackDuration || 0));
      const isVisible = typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
      const rate = Math.round((pbRef.current.playbackRate || 1) * 100) / 100;
      unsent.forEach((ev) => inFlightKeysRef.current.add(ev.idempotency_key));

      void saveFn({
        block_id: blockId,
        last_position_sec: roundedPos,
        watched_seconds: roundedWatched,
        duration_sec: dur,
        playback_rate: rate,
        is_visible: isVisible,
        ...(unsent.length
          ? {
              events: unsent,
              segments: unsent.map((ev) => ({
                start_sec: ev.start_sec,
                end_sec: ev.end_sec,
                is_visible: ev.is_visible,
              })),
            }
          : {}),
      })
        .then((res) => {
          const sentSet = new Set(unsent.map((ev) => ev.idempotency_key));
          sentSet.forEach((k) => inFlightKeysRef.current.delete(k));
          pendingEventsRef.current = pendingEventsRef.current.filter((ev) => !sentSet.has(ev.idempotency_key));
          writeOfflineVideoQueue(queueStorageKey, pendingEventsRef.current);

          let nextSnapshotWatched = roundedWatched;
          if (res && typeof res === 'object') {
            const p = res as Partial<VideoWatchProgress>;
            if (Array.isArray(p.watched_intervals)) {
              const merged = mergeWatchedIntervals(p.watched_intervals);
              watchedIntervalsRef.current = merged;
              setWatchedIntervals(merged);
            }
            if (typeof p.unique_watched_sec === 'number') {
              watchedSecondsRef.current = p.unique_watched_sec;
              setUniqueWatchedSec(p.unique_watched_sec);
              nextSnapshotWatched = Math.max(nextSnapshotWatched, Math.round(p.unique_watched_sec));
            }
            if (typeof p.max_contiguous_watched_sec === 'number' || typeof p.max_watched_sec === 'number') {
              maxAllowedPosRef.current = Math.max(
                maxAllowedPosRef.current,
                p.max_contiguous_watched_sec || 0,
                p.max_watched_sec || 0
              );
            }
          }
          lastSyncedSnapshotRef.current = {
            blockId,
            pos: roundedPos,
            watched: nextSnapshotWatched,
          };
        })
        .catch((err: unknown) => {
          const sentSet = new Set(unsent.map((ev) => ev.idempotency_key));
          sentSet.forEach((k) => inFlightKeysRef.current.delete(k));
          const status = (err as { status?: number })?.status;
          if (status === 422) {
            pendingEventsRef.current = pendingEventsRef.current.filter((ev) => !sentSet.has(ev.idempotency_key));
            writeOfflineVideoQueue(queueStorageKey, pendingEventsRef.current);
            setSeekNotice((err as Error).message || 'Chế độ STRICT: từ chối tua nhanh hoặc tốc độ bất thường.');
            if (adapterRef.current && strictSeekBlocked) {
              adapterRef.current.seek(maxAllowedPosRef.current);
              lastTickTimeRef.current = maxAllowedPosRef.current;
            }
          } else {
            // Transient network/offline error: keep in localStorage queue for retry on reconnect
            writeOfflineVideoQueue(queueStorageKey, pendingEventsRef.current);
          }
        })
        .finally(() => {
          saveInFlightRef.current = false;
        });
    },
    [mode, blockId, fallbackDuration, queueStorageKey, strictSeekBlocked]
  );

  const flushSaveProgressRef = useRef(flushSaveProgress);
  flushSaveProgressRef.current = flushSaveProgress;

  // Sync queued segments on reconnect, pause/flush when tab becomes hidden, flush ONLY on actual block change/unmount
  useEffect(() => {
    if (mode !== 'LEARNER' || typeof window === 'undefined') return;
    if (pendingEventsRef.current.length > 0 && navigator.onLine !== false) {
      flushSaveProgressRef.current(pbRef.current.currentTime, pbRef.current.duration || fallbackDuration, true);
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushSaveProgressRef.current(pbRef.current.currentTime, pbRef.current.duration || fallbackDuration, true);
        if (pbRef.current.playing) {
          setSeekNotice('Tab đang ẩn — thời gian xem không được cộng vào tiến độ STRICT.');
        }
      } else {
        lastTickTimeRef.current = pbRef.current.currentTime;
      }
    };
    const handleOnline = () => {
      if (pendingEventsRef.current.length > 0) {
        flushSaveProgressRef.current(pbRef.current.currentTime, pbRef.current.duration || fallbackDuration, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      flushSaveProgressRef.current(pbRef.current.currentTime, pbRef.current.duration || fallbackDuration, true);
    };
  }, [mode, blockId, fallbackDuration]);

  // Mount / destroy VideoPlayerAdapter cleanly
  useEffect(() => {
    let adapter: VideoPlayerAdapter | null = null;

    if ((sourceType === 'UPLOAD' || sourceType === 'DIRECT_URL') && videoElRef.current && resolvedHtml5Src) {
      adapter = new Html5VideoAdapter(videoElRef.current, fallbackDuration);
    } else if (sourceType === 'YOUTUBE' && ytHostRef.current && videoId) {
      adapter = new YouTubeIframeAdapter(ytHostRef.current, videoId, startSeconds, fallbackDuration);
    }

    adapterRef.current = adapter;
    onAdapterReady?.(adapter);

    if (!adapter) return () => onAdapterReady?.(null);

    const unsubscribe = adapter.subscribe((state) => {
      // Automatic standalone origin fallback for relative /api/v1/... stream URLs on local dev
      if (
        state.error &&
        sourceType === 'UPLOAD' &&
        !triedFallbackOriginRef.current &&
        resolvedHtml5Src.startsWith('/api/') &&
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
        window.location.port !== '8000'
      ) {
        triedFallbackOriginRef.current = true;
        setResolvedHtml5Src(`http://127.0.0.1:8000${resolvedHtml5Src}`);
        return;
      }

      setPb(state);
      const dur = state.duration > 0 ? state.duration : fallbackDuration;
      onTimeUpdate?.(state.currentTime, dur);

      // Auto-seek to learner's saved position once metadata is ready
      if (
        mode === 'LEARNER' &&
        state.ready &&
        !resumedOnceRef.current &&
        (initialProgress?.last_position_sec || 0) >= 3
      ) {
        resumedOnceRef.current = true;
        const target = dur > 2
          ? Math.min(initialProgress!.last_position_sec, Math.max(0, dur - 2))
          : initialProgress!.last_position_sec;
        lastTickTimeRef.current = target;
        adapter?.seek(target);
        return;
      }

      // Anti-tamper check for native scrub bypass & STRICT Interval Union tracking
      const prevTime = lastTickTimeRef.current;
      const delta = state.currentTime - prevTime;
      const isVisible = typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
      const maxExpectedDelta = Math.max(2.6, Math.min(2.0, state.playbackRate || 1) * 1.6);

      if (strictSeekBlocked && delta > 3.5 && state.currentTime > maxAllowedPosRef.current + 2) {
        const safePos = maxAllowedPosRef.current;
        lastTickTimeRef.current = safePos;
        adapter?.seek(safePos);
        setSeekNotice('Chế độ STRICT: chỉ công nhận thời lượng thực xem, không thể tua qua đoạn chưa học.');
        return;
      }

      if (state.playing && delta > 0 && delta <= maxExpectedDelta) {
        if (!isVisible) {
          // Tab hidden: do not accumulate intervals
        } else if ((state.playbackRate || 1) > 2.0) {
          setSeekNotice('Tốc độ vượt quá 2.0x — không tính vào tiến độ STRICT.');
        } else if (mode === 'LEARNER') {
          const nextMerged = mergeWatchedIntervals([
            ...watchedIntervalsRef.current,
            [prevTime, state.currentTime],
          ]);
          watchedIntervalsRef.current = nextMerged;
          const totalUnique = sumWatchedIntervals(nextMerged);
          watchedSecondsRef.current = totalUnique;
          setWatchedIntervals(nextMerged);
          setUniqueWatchedSec(totalUnique);
          if (state.currentTime > maxAllowedPosRef.current) {
            maxAllowedPosRef.current = state.currentTime;
          }

          const sSec = Math.max(0, Math.round(prevTime * 10) / 10);
          const eSec = Math.max(sSec, Math.round(state.currentTime * 10) / 10);
          if (eSec > sSec) {
            const lastPending = pendingEventsRef.current[pendingEventsRef.current.length - 1];
            const canCoalesce =
              lastPending &&
              !inFlightKeysRef.current.has(lastPending.idempotency_key) &&
              Math.abs(lastPending.end_sec - sSec) <= 0.6 &&
              lastPending.end_sec - lastPending.start_sec < 8;
            if (canCoalesce) {
              lastPending.end_sec = Math.max(lastPending.end_sec, eSec);
              lastPending.playback_rate = Math.round((state.playbackRate || 1) * 100) / 100;
            } else {
              eventSeqRef.current += 1;
              pendingEventsRef.current.push({
                idempotency_key: `vid_${blockId}_${Date.now()}_${eventSeqRef.current}`,
                start_sec: sSec,
                end_sec: eSec,
                playback_rate: Math.round((state.playbackRate || 1) * 100) / 100,
                is_visible: true,
              });
            }
          }
        } else {
          watchedSecondsRef.current += delta;
          if (state.currentTime > maxAllowedPosRef.current) {
            maxAllowedPosRef.current = state.currentTime;
          }
        }
      }
      lastTickTimeRef.current = state.currentTime;

      if (mode === 'LEARNER') {
        if (state.playing) flushSaveProgress(state.currentTime, dur, false);
        else if (state.ended) flushSaveProgress(state.currentTime, dur, true);
      }
    });

    return () => {
      unsubscribe();
      adapter?.destroy();
      adapterRef.current = null;
      onAdapterReady?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceType, resolvedHtml5Src, videoId, fallbackDuration]);

  // Khóa cứng trạng thái tạm dừng nếu trình phát YouTube/HTML5 tự chuyển từ BUFFERING sang PLAYING khi đang mở câu hỏi
  useEffect(() => {
    if (activeMarkerId && pb.playing) {
      adapterRef.current?.pause();
    }
  }, [activeMarkerId, pb.playing]);

  // Deterministic Marker Detection Engine (LEARNER & PREVIEW modes)
  useEffect(() => {
    if (mode === 'AUTHOR' || activeMarkerId || !pb.ready) return;
    if (unifiedMarkers.length === 0) return;

    const current = pb.currentTime;
    const prev = prevCheckTimeRef.current;

    // Nếu người học chủ động tua ngược lại trước mốc (không tính nhiễu keyframe trong 2s sau khi bấm Tiếp tục),
    // cho phép mốc chưa hoàn thành hoặc mốc ghi chú tự động dừng lại khi phát tới
    if (current < prev - 1.5 && Date.now() >= continueGraceUntilRef.current) {
      unifiedMarkers.forEach((m) => {
        const mTime = getEffectiveMarkerTime(m.timestamp_sec);
        const rt = runtimeMap[m.id];
        if (mTime > current + 0.5 && !rt?.completed) {
          handledInSessionRef.current.delete(m.id);
        }
      });
    }

    // 1. Chặn tua vượt qua mốc PAUSE_AND_ASK bắt buộc chưa hoàn thành (kể cả khi kéo trực tiếp thanh tua của YouTube)
    const blockingRequired = unifiedMarkers.find((m) => {
      const mTime = getEffectiveMarkerTime(m.timestamp_sec);
      const rt = runtimeMap[m.id];
      const answeredDone = Boolean(rt?.completed) || handledInSessionRef.current.has(m.id);
      return (
        !answeredDone &&
        m.behavior === 'PAUSE_AND_ASK' &&
        (m.is_required || !allowSeekingAhead) &&
        current > mTime + 1.5
      );
    });

    if (blockingRequired) {
      const clampTime = getEffectiveMarkerTime(blockingRequired.timestamp_sec);
      prevCheckTimeRef.current = clampTime;
      adapterRef.current?.pause();
      adapterRef.current?.seek(clampTime);
      setSeekNotice('Hãy hoàn thành câu hỏi tương tác tại mốc này trước khi tua tiếp.');
      openMarkerOverlay(blockingRequired.id, false);
      return;
    }

    // 2. Phát hiện chạm hoặc vượt mốc thời gian trong lúc phát (hỗ trợ mọi tốc độ 0.75x–2x)
    const progressedForward = current > prev && current - prev <= 3.5;
    if (!pb.playing && !pb.ended && !progressedForward) {
      prevCheckTimeRef.current = current;
      return;
    }

    const dueMarkers = unifiedMarkers.filter((m) => {
      if (handledInSessionRef.current.has(m.id)) return false;
      const rt = runtimeMap[m.id];
      // Không tự động ngắt video lại với các câu hỏi học viên đã hoàn thành (học viên có thể bấm vào chấm mốc trên thanh tua để xem lại)
      if (rt?.completed && m.behavior !== 'INFO_ONLY') return false;
      const mTime = getEffectiveMarkerTime(m.timestamp_sec);
      const crossed = prev <= mTime && current >= mTime - 0.15;
      const inWindow = current >= mTime - 0.15 && current <= mTime + 1.8;
      return crossed || inWindow;
    });

    prevCheckTimeRef.current = current;

    if (dueMarkers.length > 0) {
      const [first, ...rest] = dueMarkers;
      markerQueueRef.current = rest.map((x) => x.id);
      const firstRt = runtimeMap[first.id];
      const openAsReview = Boolean(firstRt?.completed && !firstRt?.canRetry && first.behavior !== 'INFO_ONLY');
      openMarkerOverlay(first.id, openAsReview);
    }
  }, [
    mode,
    pb.currentTime,
    pb.playing,
    pb.ended,
    pb.ready,
    activeMarkerId,
    unifiedMarkers,
    runtimeMap,
    allowSeekingAhead,
    getEffectiveMarkerTime,
    openMarkerOverlay,
  ]);

  const activeMarker = useMemo(
    () => unifiedMarkers.find((m) => m.id === activeMarkerId) || null,
    [unifiedMarkers, activeMarkerId]
  );

  const handleContinuePlayback = () => {
    if (activeMarker) {
      handledInSessionRef.current.add(activeMarker.id);
      const mTime = getEffectiveMarkerTime(activeMarker.timestamp_sec);
      prevCheckTimeRef.current = Math.max(prevCheckTimeRef.current, pbRef.current.currentTime, mTime + 0.2);
    }
    continueGraceUntilRef.current = Date.now() + 2200;
    setSeekNotice(null);
    setReviewingOnly(false);
    setSubmitResult(null);
    setSubmitError(null);

    // Pop next queued marker if multiple markers share nearly the same timestamp
    const nextQueuedId = markerQueueRef.current.shift();
    if (nextQueuedId) {
      const nextRt = runtimeMap[nextQueuedId];
      openMarkerOverlay(nextQueuedId, Boolean(nextRt?.completed && !nextRt?.canRetry));
      return;
    }

    setActiveMarkerId(null);
    if (!pb.error) {
      adapterRef.current?.play();
    }
  };

  const handleSkipMarker = () => {
    if (!activeMarker) return;
    handledInSessionRef.current.add(activeMarker.id);
    const mTime = getEffectiveMarkerTime(activeMarker.timestamp_sec);
    prevCheckTimeRef.current = Math.max(prevCheckTimeRef.current, pbRef.current.currentTime, mTime + 0.2);
    continueGraceUntilRef.current = Date.now() + 2200;
    setSeekNotice(null);
    setReviewingOnly(false);
    setSubmitResult(null);
    setSubmitError(null);
    const nextQueuedId = markerQueueRef.current.shift();
    if (nextQueuedId) {
      openMarkerOverlay(nextQueuedId, false);
      return;
    }
    setActiveMarkerId(null);
    if (!pb.error) {
      adapterRef.current?.play();
    }
  };

  const handleSubmitQuizOverlay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMarker || !activeMarker.question) return;

    const q = activeMarker.question;
    let responsePayload: Record<string, unknown> = {};

    if (q.question_type === 'SINGLE_CHOICE' || q.question_type === 'TRUE_FALSE') {
      if (!singleChoiceId) {
        setSubmitError('Vui lòng chọn một đáp án.');
        return;
      }
      responsePayload = { selected_option_id: singleChoiceId };
    } else if (q.question_type === 'MULTIPLE_CHOICE') {
      if (multiChoiceIds.length === 0) {
        setSubmitError('Vui lòng chọn ít nhất một phương án.');
        return;
      }
      responsePayload = { selected_option_ids: multiChoiceIds };
    } else {
      if (!textAnswer.trim()) {
        setSubmitError('Vui lòng nhập câu trả lời của bạn.');
        return;
      }
      responsePayload = { text: textAnswer.trim() };
    }

    setSubmitError(null);
    const prevRt = runtimeMap[activeMarker.id] || {
      completed: false,
      attemptsUsed: 0,
      isCorrect: false,
      canRetry: true,
      lastFeedback: '',
    };
    const nextAttemptNumber = prevRt.attemptsUsed + 1;

    if (mode === 'PREVIEW' || !onSubmitMarker) {
      const memRes = gradeQuestionInMemory(q as QuestionSpec, responsePayload, {
        attemptNumber: nextAttemptNumber,
        maxAttempts: activeMarker.max_attempts,
        isRequired: activeMarker.is_required,
        allowSkip: activeMarker.allow_skip,
        showAnswer: activeMarker.show_answer_after_submit !== false,
        showExplanation: activeMarker.show_explanation !== false,
      });
      setSubmitResult(memRes);
      if (memRes.can_continue) {
        handledInSessionRef.current.add(activeMarker.id);
      }
      setRuntimeMap((prev) => ({
        ...prev,
        [activeMarker.id]: {
          completed: memRes.can_continue,
          attemptsUsed: nextAttemptNumber,
          isCorrect: memRes.is_correct,
          canRetry: memRes.can_retry,
          lastFeedback: memRes.feedback,
          explanation: memRes.explanation,
        },
      }));
      return;
    }

    setSubmitting(true);
    try {
      const idemKey = `${blockId}:${activeMarker.id}:att:${nextAttemptNumber}`;
      const res = await onSubmitMarker(activeMarker.id, {
        idempotency_key: idemKey,
        response: responsePayload,
      });
      setSubmitResult(res);
      if (res.can_continue) {
        handledInSessionRef.current.add(activeMarker.id);
      }
      setRuntimeMap((prev) => ({
        ...prev,
        [activeMarker.id]: {
          completed: res.can_continue,
          attemptsUsed: res.attempt_number || nextAttemptNumber,
          isCorrect: res.is_correct,
          canRetry: res.can_retry,
          lastFeedback: res.feedback,
          explanation: res.explanation,
        },
      }));
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Không gửi được câu trả lời. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleScrub = (targetSeconds: number) => {
    if (!adapterRef.current) return;
    setSeekNotice(null);

    if (mode !== 'AUTHOR') {
      // Check if scrubbing past an unanswered required PAUSE_AND_ASK marker
      const firstBlocking = unifiedMarkers.find((m) => {
        const mTime = getEffectiveMarkerTime(m.timestamp_sec);
        const rt = runtimeMap[m.id];
        const done = Boolean(rt?.completed) || handledInSessionRef.current.has(m.id);
        return (
          !done &&
          m.behavior === 'PAUSE_AND_ASK' &&
          (m.is_required || !allowSeekingAhead) &&
          targetSeconds > mTime + 0.5
        );
      });

      if (firstBlocking) {
        const clamp = getEffectiveMarkerTime(firstBlocking.timestamp_sec);
        adapterRef.current.seek(clamp);
        setSeekNotice('Cần trả lời câu hỏi tại mốc này trước khi tua qua.');
        openMarkerOverlay(firstBlocking.id, false);
        return;
      }

      if (strictSeekBlocked && targetSeconds > maxAllowedPosRef.current + 1.5) {
        adapterRef.current.seek(maxAllowedPosRef.current);
        lastTickTimeRef.current = maxAllowedPosRef.current;
        setSeekNotice('Chế độ STRICT: chỉ công nhận phần video đã xem, không thể tua vượt tiến độ.');
        return;
      }
    }

    if (targetSeconds < pb.currentTime - 0.5) {
      unifiedMarkers.forEach((m) => {
        const mTime = getEffectiveMarkerTime(m.timestamp_sec);
        if (mTime >= targetSeconds - 0.2 && !runtimeMap[m.id]?.completed) {
          handledInSessionRef.current.delete(m.id);
        }
      });
    }
    prevCheckTimeRef.current = targetSeconds;
    adapterRef.current.seek(targetSeconds);
  };

  const togglePlay = () => {
    if (activeMarkerId) return;
    if (pb.playing) {
      adapterRef.current?.pause();
      flushSaveProgress(pb.currentTime, effectiveDuration, true);
    } else {
      if (pb.ended) {
        handledInSessionRef.current.clear();
        prevCheckTimeRef.current = 0;
        adapterRef.current?.seek(0);
      }
      adapterRef.current?.play();
    }
  };

  const progressPct =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (pb.currentTime / effectiveDuration) * 100)) : 0;

  const activeRt = activeMarker ? runtimeMap[activeMarker.id] : undefined;
  const quizOverlayOpen = Boolean(activeMarker && mode !== 'AUTHOR');

  useEffect(() => {
    if (!quizOverlayOpen || !activeMarker) return;
    const markerExhausted = Boolean(activeRt && !activeRt.canRetry && activeRt.completed);
    const canDismiss =
      activeMarker.behavior === 'INFO_ONLY' ||
      reviewingOnly ||
      Boolean(submitResult?.can_continue) ||
      markerExhausted ||
      activeMarker.behavior === 'PAUSE_OPTIONAL' ||
      (!activeMarker.is_required && activeMarker.allow_skip);
    if (!canDismiss) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (reviewingOnly || submitResult?.can_continue || markerExhausted || activeMarker.behavior === 'INFO_ONLY') {
          handleContinuePlayback();
        } else {
          handleSkipMarker();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizOverlayOpen, activeMarker, activeRt, reviewingOnly, submitResult]);

  const stageAnchorRef = useRef<HTMLDivElement>(null);
  const [stageOutOfView, setStageOutOfView] = useState(false);
  const [miniActive, setMiniActive] = useState(false);
  const [miniDismissed, setMiniDismissed] = useState(false);

  // Theo dõi khi khung video cuộn khuất khỏi màn hình (chỉ bật ở chế độ học viên)
  useEffect(() => {
    if (mode !== 'LEARNER') return;
    const anchor = stageAnchorRef.current;
    if (!anchor || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStageOutOfView(!entry.isIntersecting);
      },
      { threshold: 0.15, rootMargin: '-64px 0px 0px 0px' }
    );
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [mode]);

  // Thu nhỏ video xuống góc phải khi đang phát và cuộn xuống; giữ nguyên DOM để không ngắt phát
  useEffect(() => {
    if (mode !== 'LEARNER') {
      setMiniActive(false);
      return;
    }
    if (!stageOutOfView) {
      setMiniActive(false);
      setMiniDismissed(false);
      return;
    }
    if (quizOverlayOpen) {
      setMiniActive(false);
      stageAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (pb.playing && !miniDismissed) {
      setMiniActive(true);
    }
  }, [mode, stageOutOfView, pb.playing, miniDismissed, quizOverlayOpen]);

  const scrollBackToVideo = useCallback(() => {
    setMiniActive(false);
    setMiniDismissed(false);
    stageAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const dismissMiniPlayer = useCallback(() => {
    setMiniDismissed(true);
    setMiniActive(false);
  }, []);

  return (
    <div className={`ls-player-wrap${miniActive ? ' is-mini-active' : ''}`}>
      {title && (
        <div className="ls-player-head">
          <strong>{title}</strong>
          {unifiedMarkers.length > 0 && (
            <Tone tone="info">
              <span className="tabular-nums">{unifiedMarkers.length} mốc tương tác</span>
            </Tone>
          )}
        </div>
      )}

      {resumeBannerSec !== null && mode === 'LEARNER' && (
        <div className="ls-resume-bar">
          <span className="tabular-nums">
            Tiếp tục từ vị trí gần nhất: <strong>{formatTimestamp(resumeBannerSec)}</strong>
          </span>
          <div className="t-actions">
            <Btn
              small
              variant="ghost"
              onClick={() => {
                setResumeBannerSec(null);
                handledInSessionRef.current.clear();
                prevCheckTimeRef.current = 0;
                adapterRef.current?.seek(0);
              }}
            >
              Xem từ đầu
            </Btn>
            <Btn small variant="quiet" onClick={() => setResumeBannerSec(null)}>
              Đóng
            </Btn>
          </div>
        </div>
      )}

      <div
        ref={stageAnchorRef}
        className={`ls-player-stage-anchor${miniActive ? ' is-placeholder-open' : ''}`}
      >
        {miniActive && (
          <div className="ls-mini-placeholder" role="status">
            <span>Video đang phát thu nhỏ ở góc phải bên dưới</span>
            <Btn small variant="secondary" onClick={scrollBackToVideo}>
              Đưa video về đây
            </Btn>
          </div>
        )}
        <div
          className={`ls-player-stage${quizOverlayOpen ? ' is-quiz-active' : ''}${miniActive ? ' is-mini-floating' : ''}`}
        >
          {miniActive && (
            <div className="ls-mini-bar">
              <div className="ls-mini-bar__left">
                <button
                  type="button"
                  className="ls-mini-btn"
                  onClick={togglePlay}
                  aria-label={pb.playing ? 'Tạm dừng video' : 'Phát video'}
                  title={pb.playing ? 'Tạm dừng' : 'Phát tiếp'}
                >
                  {pb.playing ? <IconPause size={14} /> : <IconPlay size={14} />}
                </button>
                <button
                  type="button"
                  className="ls-mini-btn"
                  onClick={() => adapterRef.current?.setMuted(!pb.muted)}
                  aria-label={pb.muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
                  title={pb.muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
                >
                  {pb.muted ? <IconVolumeX size={14} /> : <IconVolume2 size={14} />}
                </button>
                <span className="ls-mini-time tabular-nums">
                  {formatTimestamp(pb.currentTime)} / {formatTimestamp(effectiveDuration)}
                </span>
              </div>
              <div className="ls-mini-bar__right">
                <button
                  type="button"
                  className="ls-mini-btn"
                  onClick={scrollBackToVideo}
                  aria-label="Quay lại vị trí video"
                  title="Quay lại video"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M15 3H3v12" />
                    <path d="M3 3l18 18" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="ls-mini-btn"
                  onClick={dismissMiniPlayer}
                  aria-label="Đóng trình phát thu nhỏ"
                  title="Đóng thu nhỏ"
                >
                  <IconX size={14} />
                </button>
              </div>
            </div>
          )}
        {(sourceType === 'UPLOAD' || sourceType === 'DIRECT_URL') && (
          <video
            ref={videoElRef}
            src={resolvedHtml5Src || undefined}
            poster={extractImageUrlCandidates(thumbnailUrl)[0] || undefined}
            preload="metadata"
            playsInline
            onClick={togglePlay}
            className="ls-player-video"
          />
        )}

        {sourceType === 'YOUTUBE' && (
          <div ref={ytHostRef} className="ls-player-yt-host" />
        )}

        {!pb.error && !pb.ready && !activeMarker && (
          <div className="ls-player-poster-overlay" aria-hidden="true">
            {(thumbnailUrl || (sourceType === 'YOUTUBE' && videoId)) && (
              <img
                src={
                  extractImageUrlCandidates(thumbnailUrl)[0] ||
                  (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '')
                }
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="ls-player-poster-overlay__img"
              />
            )}
            <span className="ls-player-poster-overlay__play">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="7 4 20 12 7 20 7 4" />
              </svg>
            </span>
          </div>
        )}

        {pb.error && (
          <div className="ls-player-error" role="alert">
            {(thumbnailUrl || (sourceType === 'YOUTUBE' && videoId)) && (
              <img
                src={
                  extractImageUrlCandidates(thumbnailUrl)[0] ||
                  (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '')
                }
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  opacity: 0.22,
                  pointerEvents: 'none',
                }}
              />
            )}
            <div
              style={{
                position: 'relative',
                zIndex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
                maxWidth: '60ch',
              }}
            >
              <strong>Không phát được video ngay trong khung</strong>
              <p style={{ margin: 0 }}>{pb.error}</p>
              <div className="t-actions" style={{ justifyContent: 'center' }}>
                {sourceType === 'YOUTUBE' && videoId && (
                  <a
                    className="t-btn t-btn--primary"
                    href={buildYouTubeWatchUrl(videoId, startSeconds)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      const fallbackDur = Math.max(180, effectiveDuration || 0);
                      watchedSecondsRef.current = Math.max(watchedSecondsRef.current, fallbackDur);
                      flushSaveProgress(fallbackDur, fallbackDur, true);
                    }}
                  >
                    Mở trực tiếp trên YouTube ↗
                  </a>
                )}
                {sourceType === 'DIRECT_URL' && directUrl && (
                  <a
                    className="t-btn t-btn--primary"
                    href={directUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      const fallbackDur = Math.max(180, effectiveDuration || 0);
                      watchedSecondsRef.current = Math.max(watchedSecondsRef.current, fallbackDur);
                      flushSaveProgress(fallbackDur, fallbackDur, true);
                    }}
                  >
                    Mở liên kết nguồn ↗
                  </a>
                )}
              </div>

              {mode !== 'AUTHOR' && unifiedMarkers.length > 0 && (
                <div className="t-actions" style={{ justifyContent: 'center', marginTop: 4 }}>
                  {unifiedMarkers.map((m, idx) => {
                    const done = Boolean(runtimeMap[m.id]?.completed);
                    return (
                      <Btn
                        key={m.id}
                        small
                        variant={done ? 'secondary' : 'primary'}
                        onClick={() => openMarkerOverlay(m.id, done && m.allow_review !== false)}
                      >
                        {done ? '✓ ' : ''}Câu hỏi {idx + 1} ({formatTimestamp(m.timestamp_sec)})
                      </Btn>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Interactive Timestamp Video Quiz Overlay */}
        {activeMarker && mode !== 'AUTHOR' && (() => {
          const markerTimeStr = formatTimestamp(getEffectiveMarkerTime(activeMarker.timestamp_sec));
          const markerExhausted = Boolean(activeRt && !activeRt.canRetry && activeRt.completed);
          const quizLocked = Boolean(submitResult && !submitResult.can_retry) || markerExhausted || reviewingOnly;
          const isInfoOnly = activeMarker.behavior === 'INFO_ONLY' || !activeMarker.question;
          const canSkip =
            (reviewingOnly ||
              activeMarker.behavior === 'PAUSE_OPTIONAL' ||
              (!activeMarker.is_required && activeMarker.allow_skip)) &&
            !submitResult?.can_continue &&
            !markerExhausted;
          const canContinue = isInfoOnly || reviewingOnly || Boolean(submitResult?.can_continue) || markerExhausted;
          const showCustomTitle =
            Boolean(activeMarker.title?.trim()) &&
            !/^câu hỏi tại \d{1,2}:\d{2}/i.test(activeMarker.title.trim());
          const options = activeMarker.question?.options || [];
          const isCompactOptionGrid =
            options.length >= 2 &&
            options.length <= 6 &&
            options.every((o) => String(o.text || '').trim().length <= 36);
          const feedbackShown = Boolean(
            submitResult || ((reviewingOnly || markerExhausted) && activeRt?.lastFeedback)
          );
          const feedbackCorrect = submitResult ? submitResult.is_correct : Boolean(activeRt?.isCorrect);

          return (
            <div className="ls-quiz-overlay" role="dialog" aria-modal="true" aria-label="Câu hỏi tương tác trong video">
              <div className="ls-quiz-card">
                <div className="ls-quiz-card__head">
                  <div className="ls-quiz-card__meta">
                    <span className="ls-quiz-time-chip tabular-nums">{markerTimeStr}</span>
                    {isInfoOnly ? (
                      <Tone tone="info">Ghi chú kiến thức</Tone>
                    ) : reviewingOnly || markerExhausted ? (
                      <Tone tone="success">
                        {feedbackCorrect ? 'Đã hoàn thành' : 'Xem lại câu hỏi'}
                      </Tone>
                    ) : activeMarker.is_required ? (
                      <Tone tone="warning">Bắt buộc</Tone>
                    ) : (
                      <Tone tone="neutral">Câu hỏi nhanh</Tone>
                    )}
                    {activeMarker.origin === 'CLASS_CUSTOM' && <Tone tone="info">Riêng lớp</Tone>}
                  </div>

                  <div className="ls-quiz-card__head-right">
                    {activeMarker.max_attempts > 0 && !isInfoOnly && (
                      <span className="ls-quiz-attempts tabular-nums">
                        Lượt {activeRt?.attemptsUsed || 0}/{activeMarker.max_attempts}
                      </span>
                    )}
                    {(canContinue || canSkip) && (
                      <button
                        type="button"
                        className="ls-quiz-close-btn"
                        aria-label="Đóng và quay lại video"
                        title="Đóng (Esc)"
                        onClick={canContinue ? handleContinuePlayback : handleSkipMarker}
                      >
                        <IconX size={15} />
                      </button>
                    )}
                  </div>
                </div>

                {isInfoOnly ? (
                  <>
                    <div className="ls-quiz-card__body">
                      {showCustomTitle && <h3 className="ls-quiz-card__title"><MathText text={activeMarker.title} /></h3>}
                      <p className="ls-quiz-card__prompt" style={{ fontWeight: 400, whiteSpace: 'pre-wrap' }}>
                        <MathText text={activeMarker.info_body || 'Ghi chú trọng tâm từ giảng viên tại thời điểm này.'} />
                      </p>
                    </div>
                    <div className="ls-quiz-card__foot">
                      <div />
                      <Btn variant="primary" onClick={handleContinuePlayback}>
                        <IconPlay size={14} /> Đã hiểu & Tiếp tục xem
                      </Btn>
                    </div>
                  </>
                ) : (
                  <form className="ls-quiz-form" onSubmit={handleSubmitQuizOverlay}>
                    <div className="ls-quiz-card__body">
                      {showCustomTitle && <span className="ls-quiz-card__eyebrow">{activeMarker.title}</span>}
                      <h3 className="ls-quiz-card__prompt"><MathText text={activeMarker.question!.prompt} /></h3>

                      {(activeMarker.question!.question_type === 'SINGLE_CHOICE' ||
                        activeMarker.question!.question_type === 'TRUE_FALSE') && (
                        <div
                          className={`ls-quiz-options ${isCompactOptionGrid ? 'is-compact-grid' : ''}`}
                          role="radiogroup"
                          aria-label="Danh sách phương án"
                        >
                          {options.map((opt, idx) => {
                            const selected = singleChoiceId === opt.id;
                            const letter = String.fromCharCode(65 + idx);
                            const optStateClass =
                              selected && feedbackShown
                                ? feedbackCorrect
                                  ? 'is-result-correct'
                                  : 'is-result-wrong'
                                : '';
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                className={`ls-quiz-choice ${selected ? 'is-selected' : ''} ${optStateClass}`}
                                aria-pressed={selected}
                                disabled={submitting || quizLocked}
                                onClick={() => {
                                  setSingleChoiceId(opt.id);
                                  if (submitResult?.can_retry) setSubmitResult(null);
                                }}
                              >
                                <span className="ls-quiz-choice__key" aria-hidden="true">
                                  {letter}
                                </span>
                                <span className="ls-quiz-choice__text"><MathText text={opt.text} /></span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {activeMarker.question!.question_type === 'MULTIPLE_CHOICE' && (
                        <div
                          className={`ls-quiz-options ${isCompactOptionGrid ? 'is-compact-grid' : ''}`}
                          role="group"
                          aria-label="Chọn nhiều đáp án"
                        >
                          {options.map((opt) => {
                            const selected = multiChoiceIds.includes(opt.id);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                className={`ls-quiz-choice ${selected ? 'is-selected' : ''}`}
                                aria-pressed={selected}
                                disabled={submitting || quizLocked}
                                onClick={() => {
                                  setMultiChoiceIds((prev) =>
                                    prev.includes(opt.id) ? prev.filter((x) => x !== opt.id) : [...prev, opt.id]
                                  );
                                  if (submitResult?.can_retry) setSubmitResult(null);
                                }}
                              >
                                <span className="ls-quiz-choice__check" aria-hidden="true">
                                  {selected ? <IconCheck size={13} /> : null}
                                </span>
                                <span className="ls-quiz-choice__text"><MathText text={opt.text} /></span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {activeMarker.question!.question_type === 'FILL_BLANK' && (
                        <LatexInputControl
                          as="input"
                          allowBareLatex
                          value={textAnswer}
                          disabled={submitting || quizLocked}
                          onChange={(next) => {
                            setTextAnswer(next);
                            if (submitResult?.can_retry) setSubmitResult(null);
                          }}
                          placeholder="Nhập đáp án ngắn gọn (có thể chèn công thức LaTeX)…"
                          ariaLabel="Đáp án điền vào chỗ trống"
                          toggleLabel="Công thức LaTeX"
                        />
                      )}

                      {activeMarker.question!.question_type === 'SHORT_ANSWER' && (
                        <LatexInputControl
                          as="textarea"
                          rows={3}
                          value={textAnswer}
                          disabled={submitting || quizLocked}
                          onChange={(next) => {
                            setTextAnswer(next);
                            if (submitResult?.can_retry) setSubmitResult(null);
                          }}
                          placeholder="Trình bày câu trả lời của bạn (có thể chèn công thức LaTeX)…"
                          ariaLabel="Câu trả lời tự luận ngắn"
                          toggleLabel="Công thức LaTeX"
                        />
                      )}

                      {submitError && (
                        <p className="t-field__error" role="alert" style={{ margin: 0 }}>
                          {submitError}
                        </p>
                      )}

                      {feedbackShown && (
                        <div
                          className={`ls-quiz-feedback ${feedbackCorrect ? 'is-correct' : 'is-wrong'}`}
                          role="status"
                        >
                          <strong className="ls-quiz-feedback__title">
                            {feedbackCorrect ? <IconCheck size={15} /> : <IconX size={15} />}
                            <span>{feedbackCorrect ? 'Chính xác!' : 'Chưa chính xác'}</span>
                          </strong>
                          <span><MathText text={submitResult ? submitResult.feedback : activeRt?.lastFeedback} /></span>
                          {(submitResult?.explanation || activeMarker.question!.explanation) && (
                            <span className="ls-quiz-feedback__explain">
                              <strong>Giải thích:</strong> <MathText text={submitResult?.explanation || activeMarker.question!.explanation} />
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="ls-quiz-card__foot">
                      <div>
                        {canSkip && (
                          <Btn variant="ghost" onClick={handleSkipMarker}>
                            {reviewingOnly ? 'Đóng xem lại' : 'Bỏ qua & xem tiếp'}
                          </Btn>
                        )}
                      </div>
                      <div className="t-actions">
                        {!reviewingOnly && !markerExhausted && (!submitResult || submitResult.can_retry) && (
                          <Btn type="submit" variant="primary" loading={submitting}>
                            {submitResult?.can_retry ? 'Thử lại đáp án khác' : 'Kiểm tra đáp án'}
                          </Btn>
                        )}
                        {canContinue && (
                          <Btn variant="primary" onClick={handleContinuePlayback}>
                            <IconPlay size={14} />
                            <span>{pb.error ? 'Đóng câu hỏi' : 'Tiếp tục xem video'}</span>
                          </Btn>
                        )}
                      </div>
                    </div>
                  </form>
                )}
              </div>
            </div>
          );
        })()}
      </div>
      </div>

      {/* Accessible Transport & Interactive Marker Timeline */}
      <div className="ls-transport">
        <div
          className="ls-scrub-track"
          onClick={(e) => {
            if (effectiveDuration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            handleScrub(ratio * effectiveDuration);
          }}
          role="slider"
          tabIndex={0}
          aria-label="Thanh tiến trình video"
          aria-valuemin={0}
          aria-valuemax={Math.round(effectiveDuration)}
          aria-valuenow={Math.round(pb.currentTime)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              handleScrub(pb.currentTime + 5);
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              handleScrub(Math.max(0, pb.currentTime - 5));
            }
          }}
        >
          <div className="ls-scrub-bar" style={{ position: 'relative' }}>
            {effectiveDuration > 0 &&
              watchedIntervals.map(([s, e], idx) => {
                const left = Math.max(0, Math.min(100, (s / effectiveDuration) * 100));
                const width = Math.max(0, Math.min(100 - left, ((e - s) / effectiveDuration) * 100));
                if (width <= 0) return null;
                return (
                  <span
                    key={`${s}-${e}-${idx}`}
                    className="m-strict-interval"
                    style={{ left: `${left}%`, width: `${width}%`, zIndex: 1, opacity: 0.45 }}
                  />
                );
              })}
            <div className="ls-scrub-fill" style={{ width: `${progressPct}%`, position: 'relative', zIndex: 2 }} />
          </div>

          {effectiveDuration > 0 &&
            unifiedMarkers.map((m) => {
              const mTime = getEffectiveMarkerTime(m.timestamp_sec);
              const leftPct = Math.min(99, Math.max(1, (mTime / effectiveDuration) * 100));
              const rt = runtimeMap[m.id];
              const isDone = Boolean(rt?.completed);
              const canClickReview =
                mode !== 'AUTHOR' &&
                (Boolean(pb.error) || (isDone ? m.allow_review !== false : !m.is_required || allowSeekingAhead));
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`ls-marker-pin ${isDone ? 'is-done' : ''} ${
                    m.behavior === 'INFO_ONLY' ? 'is-info' : ''
                  }`}
                  style={{ left: `clamp(22px, ${leftPct}%, calc(100% - 22px))` }}
                  title={`${formatTimestamp(mTime)} — ${m.title || m.question?.prompt || 'Mốc tương tác'}`}
                  aria-label={`Mốc tương tác tại ${formatTimestamp(mTime)}`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    if (mode === 'AUTHOR') {
                      adapterRef.current?.seek(mTime);
                      return;
                    }
                    if (pb.error) {
                      openMarkerOverlay(m.id, isDone && m.allow_review !== false);
                      return;
                    }
                    if (isDone && m.allow_review !== false) {
                      adapterRef.current?.seek(mTime);
                      openMarkerOverlay(m.id, true);
                    } else if (canClickReview) {
                      handleScrub(mTime);
                    }
                  }}
                >
                  <span className="ls-marker-pin__dot" />
                </button>
              );
            })}
        </div>

        <div className="ls-transport-controls">
          <div className="t-actions">
            <button
              type="button"
              className="t-icon-btn"
              onClick={togglePlay}
              aria-label={pb.playing ? 'Tạm dừng video' : 'Phát video'}
            >
              {pb.playing ? <IconPause size={15} /> : <IconPlay size={15} />}
            </button>
            <button
              type="button"
              className="t-icon-btn"
              onClick={() => handleScrub(Math.max(0, pb.currentTime - 10))}
              aria-label="Lùi lại 10 giây"
              title="Lùi 10 giây"
            >
              <IconRotateCcw size={15} />
            </button>
            <span className="ls-time-readout tabular-nums">
              {formatTimestamp(pb.currentTime)} / {formatTimestamp(effectiveDuration)}
            </span>
          </div>

          <div className="t-actions">
            <UiSelect
              className="t-input ls-speed-select tabular-nums"
              aria-label="Tốc độ phát"
              value={String(pb.playbackRate)}
              onChange={(e) => adapterRef.current?.setPlaybackRate(Number(e.target.value))}
            >
              {[0.75, 1, 1.25, 1.5, 2].map((r) => (
                <option key={r} value={String(r)}>
                  {r}x
                </option>
              ))}
            </UiSelect>
            <button
              type="button"
              className="t-icon-btn"
              onClick={() => adapterRef.current?.setMuted(!pb.muted)}
              aria-label={pb.muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
            >
              {pb.muted ? <IconVolumeX size={15} /> : <IconVolume2 size={15} />}
            </button>
            {sourceType === 'YOUTUBE' && videoId && (
              <a
                className="t-btn t-btn--small t-btn--ghost"
                href={buildYouTubeWatchUrl(videoId, Math.floor(pb.currentTime || startSeconds))}
                target="_blank"
                rel="noopener noreferrer"
              >
                YouTube ↗
              </a>
            )}
          </div>
        </div>

        {seekNotice && (
          <div className="ls-seek-notice" role="status">
            {seekNotice}
          </div>
        )}
      </div>

      {description && <p className="ls-player-caption">{description}</p>}
    </div>
  );
};
