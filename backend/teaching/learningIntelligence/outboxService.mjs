/**
 * Learning Intelligence — Serverless-Ready SQL Outbox (`mastery_processing_jobs`).
 *
 * Hỗ trợ đầy đủ cho mô hình Vercel Serverless / Node worker:
 *  - Idempotent enqueue (`ON CONFLICT (idempotency_key) DO NOTHING`)
 *  - Lease locking có TTL (`lease_owner`, `leased_until`)
 *  - Thứ tự FIFO chặt chẽ theo `sequence_key` (`student + profile`)
 *  - Exponential backoff retry (`RETRY_WAIT`) & Dead-letter (`DEAD_LETTER`)
 *  - Manual retry / Replay trạng thái
 */

import crypto from 'node:crypto';
import { fail, nowIso } from '../http.mjs';
import { safeJson } from '../scope.mjs';
import { processInteractionForStudent, rebuildStudentProfileMastery } from './masteryEngine.mjs';

export async function enqueueOutboxJob(
  db,
  {
    deploymentKey,
    tenantKey,
    idempotencyKey,
    jobType,
    sequenceKey,
    studentId = null,
    subjectClassId = null,
    profileId = null,
    profileVersionId = null,
    interactionId = null,
    payload = {},
    maxAttempts = 5,
  }
) {
  const now = nowIso();
  const id = `mpj_${crypto.randomBytes(6).toString('hex')}`;
  await db
    .prepare(
      `INSERT INTO mastery_processing_jobs (
         id, deployment_key, tenant_key, idempotency_key, job_type, sequence_key,
         student_id, subject_class_id, profile_id, profile_version_id, interaction_id,
         payload_json, status, attempt_count, max_attempts, next_run_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, ?, ?, ?, ?)
       ON CONFLICT (idempotency_key) DO NOTHING`
    )
    .run(
      id,
      deploymentKey,
      tenantKey,
      idempotencyKey,
      jobType,
      sequenceKey,
      studentId,
      subjectClassId,
      profileId,
      profileVersionId,
      interactionId,
      JSON.stringify(payload || {}),
      maxAttempts,
      now,
      now,
      now
    );
  if (studentId && profileId && ['REVISION_INVALIDATION', 'BACKFILL_APPLIED', 'REPLAY_STUDENT'].includes(String(jobType))) {
    await db
      .prepare(
        `UPDATE student_model_states
         SET needs_replay = 1, updated_at = ?
         WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ?`
      )
      .run(now, deploymentKey, tenantKey, studentId, profileId);
  }
  return id;
}

export async function leaseAndProcessOutboxJobs(
  db,
  scope,
  {
    workerId = `worker_${crypto.randomBytes(3).toString('hex')}`,
    batchSize = 25,
    leaseMs = 30000,
    simulateFailureIds = [],
    sequenceKey = null,
    inlineHotPath = false,
  } = {}
) {
  const now = nowIso();
  const leaseUntil = new Date(Date.now() + leaseMs).toISOString();
  const failSet = new Set((simulateFailureIds || []).map(String));

  let candSql = `SELECT * FROM mastery_processing_jobs
       WHERE deployment_key = ? AND tenant_key = ?`;
  const candParams = [scope.deploymentKey, scope.tenantKey];
  if (sequenceKey) {
    candSql += ' AND sequence_key = ?';
    candParams.push(sequenceKey);
  }
  candSql += `
         AND (
           (status IN ('PENDING', 'RETRY_WAIT') AND next_run_at <= ?)
           OR (status = 'LEASED' AND leased_until IS NOT NULL AND leased_until < ?)
         )
       ORDER BY created_at ASC, id ASC
       LIMIT ?`;
  candParams.push(now, now, Math.min(200, Math.max(1, Number(batchSize) || 25)));

  const candidates = await db.prepare(candSql).all(...candParams);

  let completed = 0;
  let claimedCount = 0;
  let retried = 0;
  let deadLettered = 0;
  let skippedBlocked = 0;

  for (const job of candidates) {
    // Kiểm soát thứ tự FIFO theo sequence_key: không xử lý job sau nếu job trước chưa hoàn thành
    const earlierBlocker = await db
      .prepare(
        `SELECT id, status FROM mastery_processing_jobs
         WHERE deployment_key = ? AND tenant_key = ? AND sequence_key = ?
           AND id <> ? AND (created_at < ? OR (created_at = ? AND id < ?))
           AND status IN ('PENDING', 'LEASED', 'RETRY_WAIT', 'DEAD_LETTER')
         LIMIT 1`
      )
      .get(scope.deploymentKey, scope.tenantKey, job.sequence_key, job.id, job.created_at, job.created_at, job.id);

    if (earlierBlocker) {
      skippedBlocked += 1;
      continue;
    }

    const claim = await db
      .prepare(
        `UPDATE mastery_processing_jobs
         SET status = 'LEASED', lease_owner = ?, leased_until = ?,
             attempt_count = attempt_count + 1, updated_at = ?
         WHERE id = ?
           AND (status IN ('PENDING', 'RETRY_WAIT') OR (status = 'LEASED' AND leased_until < ?))`
      )
      .run(workerId, leaseUntil, now, job.id, now);

    if (!claim || Number(claim.changes || 0) === 0) continue;
    claimedCount += 1;

    const currentAttempts = Number(job.attempt_count || 0) + 1;
    const enqueueExternalAsync = async (defList = []) => {
      for (const def of defList || []) {
        const dktSeq = `${job.sequence_key}:dkt:${def.model_version_id}`;
        const isReplayMode = def.mode === 'REPLAY' || !def.interaction_id;
        if (isReplayMode) {
          // Supersede older pending incremental DKT jobs so incremental step never races with full replay
          await db
            .prepare(
              `UPDATE mastery_processing_jobs
               SET status = 'COMPLETED', processed_at = ?, updated_at = ?
               WHERE deployment_key = ? AND tenant_key = ? AND sequence_key = ?
                 AND status IN ('PENDING', 'RETRY_WAIT')`
            )
            .run(nowIso(), nowIso(), scope.deploymentKey, scope.tenantKey, dktSeq);
        }
        await enqueueOutboxJob(db, {
          deploymentKey: scope.deploymentKey,
          tenantKey: scope.tenantKey,
          idempotencyKey: isReplayMode
            ? `job:dkt_replay:${job.id}:${def.model_version_id}`
            : `job:dkt_sync:${def.interaction_id || job.id}:${def.model_version_id}`,
          jobType: isReplayMode ? 'REPLAY_STUDENT' : 'INTERACTION_CAPTURED',
          sequenceKey: dktSeq,
          studentId: job.student_id,
          subjectClassId: job.subject_class_id || null,
          profileId: job.profile_id,
          profileVersionId: job.profile_version_id || null,
          interactionId: isReplayMode ? null : (def.interaction_id || job.interaction_id || null),
          payload: {
            sync_mode: 'DKT_ASYNC',
            interaction_id: isReplayMode ? null : (def.interaction_id || job.interaction_id || null),
            model_version_id: def.model_version_id,
          },
        });
      }
    };

    try {
      if (failSet.has(job.id)) {
        throw new Error('SIMULATED_OUTBOX_PROCESSING_ERROR');
      }
      if (job.interaction_id) {
        const inter = await db.prepare('SELECT id, mapping_status, is_effective_revision FROM learning_interactions WHERE id = ?').get(job.interaction_id);
        if (!inter) throw new Error('INTERACTION_MISSING');
      }
      // Phase 2/3: thực thi cập nhật Mastery Engine hoặc Replay xác định theo sequence_key
      if (job.student_id && job.profile_id) {
        const jobPayload = safeJson(job.payload_json, {});
        if (jobPayload?.sync_mode === 'DKT_ASYNC' && jobPayload?.model_version_id) {
          await processInteractionForStudent(db, scope, {
            studentId: job.student_id,
            profileId: job.profile_id,
            profileVersionId: job.profile_version_id || null,
            interactionId: jobPayload?.interaction_id || job.interaction_id || null,
            targetModelVersionId: jobPayload.model_version_id,
            forceReplay: job.job_type === 'REPLAY_STUDENT' || (!jobPayload?.interaction_id && !job.interaction_id),
            inlineHotPath: false,
          });
        } else if (job.job_type === 'INTERACTION_CAPTURED') {
          const proc = await processInteractionForStudent(db, scope, {
            studentId: job.student_id,
            profileId: job.profile_id,
            profileVersionId: job.profile_version_id || null,
            interactionId: job.interaction_id,
            forceReplay: false,
            inlineHotPath,
          });
          await enqueueExternalAsync(proc?.deferred_external_models);
        } else {
          const rebuilt = await rebuildStudentProfileMastery(db, scope, {
            studentId: job.student_id,
            profileId: job.profile_id,
            profileVersionId: job.profile_version_id || null,
            inlineHotPath,
          });
          await enqueueExternalAsync(rebuilt?.deferred_external_models);
        }
      }
      await db
        .prepare(
          `UPDATE mastery_processing_jobs
           SET status = 'COMPLETED', lease_owner = NULL, leased_until = NULL,
               last_error_code = NULL, last_error_message = NULL,
               processed_at = ?, updated_at = ?
           WHERE id = ? AND lease_owner = ?`
        )
        .run(nowIso(), nowIso(), job.id, workerId);
      completed += 1;
    } catch (err) {
      const maxAtt = Number(job.max_attempts || 5);
      const isDead = currentAttempts >= maxAtt;
      const delaySec = Math.min(300, Math.pow(2, currentAttempts));
      const nextRunAt = new Date(Date.now() + delaySec * 1000).toISOString();
      const errMsg = String(err?.message || 'Lỗi xử lý hàng đợi').slice(0, 400);
      await db
        .prepare(
          `UPDATE mastery_processing_jobs
           SET status = ?, lease_owner = NULL, leased_until = NULL,
               next_run_at = ?, last_error_code = ?, last_error_message = ?, updated_at = ?
           WHERE id = ? AND lease_owner = ?`
        )
        .run(
          isDead ? 'DEAD_LETTER' : 'RETRY_WAIT',
          nextRunAt,
          isDead ? 'MAX_RETRIES_EXCEEDED' : 'PROCESSING_ERROR',
          errMsg,
          nowIso(),
          job.id,
          workerId
        );
      if (job.student_id && job.profile_id) {
        const jobPayload = safeJson(job.payload_json, {});
        if (jobPayload?.model_version_id) {
          await db
            .prepare(
              `UPDATE student_model_states SET needs_replay = 1, updated_at = ?
               WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND model_version_id = ?`
            )
            .run(nowIso(), scope.deploymentKey, scope.tenantKey, job.student_id, job.profile_id, jobPayload.model_version_id);
        } else {
          await db
            .prepare(
              `UPDATE student_model_states SET needs_replay = 1, updated_at = ?
               WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ?`
            )
            .run(nowIso(), scope.deploymentKey, scope.tenantKey, job.student_id, job.profile_id);
        }
      }
      if (isDead) deadLettered += 1;
      else retried += 1;
    }
  }

  return {
    scanned: candidates.length,
    claimed_count: claimedCount,
    completed,
    processed_count: completed,
    retried,
    dead_lettered: deadLettered,
    failed_count: retried + deadLettered,
    skipped_fifo_blocked: skippedBlocked,
  };
}

export async function retryDeadLetterJob(db, scope, jobId) {
  const row = await db
    .prepare('SELECT * FROM mastery_processing_jobs WHERE id = ? AND deployment_key = ? AND tenant_key = ?')
    .get(jobId, scope.deploymentKey, scope.tenantKey);
  if (!row) fail(404, 'JOB_NOT_FOUND', 'Không tìm thấy tác vụ trong hàng đợi.');
  if (!['DEAD_LETTER', 'RETRY_WAIT'].includes(row.status)) {
    fail(409, 'JOB_NOT_RETRYABLE', 'Chỉ có thể chạy lại tác vụ đang chờ thử lại hoặc đã lỗi ngừng thử.');
  }
  const now = nowIso();
  await db
    .prepare(
      `UPDATE mastery_processing_jobs
       SET status = 'PENDING', attempt_count = 0, lease_owner = NULL, leased_until = NULL,
           next_run_at = ?, last_error_code = NULL, last_error_message = NULL, updated_at = ?
       WHERE id = ?`
    )
    .run(now, now, row.id);
  return await db.prepare('SELECT * FROM mastery_processing_jobs WHERE id = ?').get(row.id);
}

export async function getOutboxStatusSummary(db, scope) {
  const rows = await db
    .prepare(
      `SELECT status, COUNT(*) AS cnt
       FROM mastery_processing_jobs
       WHERE deployment_key = ? AND tenant_key = ?
       GROUP BY status`
    )
    .all(scope.deploymentKey, scope.tenantKey);
  const byStatus = { PENDING: 0, LEASED: 0, COMPLETED: 0, RETRY_WAIT: 0, DEAD_LETTER: 0 };
  for (const r of rows) byStatus[r.status] = Number(r.cnt || 0);
  const recentFailed = await db
    .prepare(
      `SELECT id, job_type, sequence_key, status, attempt_count, max_attempts, last_error_code, last_error_message, next_run_at, updated_at
       FROM mastery_processing_jobs
       WHERE deployment_key = ? AND tenant_key = ? AND status IN ('RETRY_WAIT', 'DEAD_LETTER')
       ORDER BY updated_at DESC LIMIT 20`
    )
    .all(scope.deploymentKey, scope.tenantKey);
  const recentJobsRaw = await db
    .prepare(
      `SELECT id, job_type, sequence_key, status, attempt_count, max_attempts, last_error_code, last_error_message, next_run_at, created_at, processed_at, updated_at
       FROM mastery_processing_jobs
       WHERE deployment_key = ? AND tenant_key = ?
       ORDER BY updated_at DESC LIMIT 20`
    )
    .all(scope.deploymentKey, scope.tenantKey);
  const recentJobs = recentJobsRaw.map((r) => ({
    ...r,
    last_error: r.last_error_message || null,
  }));
  return {
    counts: {
      ...byStatus,
      PROCESSING: byStatus.LEASED,
      DONE: byStatus.COMPLETED,
      FAILED: byStatus.RETRY_WAIT,
    },
    failed_jobs: recentFailed,
    recent_jobs: recentJobs,
  };
}

export async function enqueueStudentReplayJob(db, scope, { studentId, profileId, profileVersionId = null, subjectClassId = null, reason = 'MANUAL_RECOMPUTE' }) {
  const sequenceKey = `${scope.deploymentKey}:${scope.tenantKey}:${studentId}:${profileId}`;
  const idemKey = `job:replay:${sequenceKey}:${Date.now()}:${crypto.randomBytes(3).toString('hex')}`;
  return await enqueueOutboxJob(db, {
    deploymentKey: scope.deploymentKey,
    tenantKey: scope.tenantKey,
    idempotencyKey: idemKey,
    jobType: 'REPLAY_STUDENT',
    sequenceKey,
    studentId,
    subjectClassId,
    profileId,
    profileVersionId,
    interactionId: null,
    payload: { reason },
  });
}

/**
 * Xử lý nối tiếp hàng đợi cho 1 cặp (student, profile) trong môi trường Vercel Serverless / SQLite
 * mà tuyệt đối không làm gián đoạn luồng nộp bài hay chấm điểm nếu xảy ra sự cố bất thường.
 */
export async function drainStudentOutboxSafely(db, scope, { studentId, profileId } = {}) {
  if (process.env.LMSPLUS_LI_DEFER_OUTBOX === '1') {
    return { deferred: true };
  }
  if (!studentId || !profileId || !scope?.deploymentKey) return { skipped: true };
  const sequenceKey = `${scope.deploymentKey}:${scope.tenantKey}:${studentId}:${profileId}`;
  try {
    return await leaseAndProcessOutboxJobs(db, scope, {
      batchSize: 50,
      sequenceKey,
      inlineHotPath: true,
    });
  } catch (err) {
    console.warn('[LI outbox inline drain warning]', err?.message || err);
    return { error: String(err?.message || 'OUTBOX_DRAIN_FAILED') };
  }
}
