/**
 * LMSPLUS Teaching Module — bộ định tuyến cho /api/v1/teaching/*
 */

import { ApiError } from './http.mjs';
import { isUniqueViolation, isForeignKeyViolation, isCheckViolation } from '../db/client.mjs';
import { resolveJwtSecret, buildSecurityAndCorsHeaders } from '../common/security.mjs';
import { createStorageAdapter } from '../storage/adapter.mjs';
import { registerDepartmentRoutes } from '../organization/departments.mjs';
import { registerTenantRoutes } from '../organization/tenants.mjs';
import { registerUsersRoutes } from '../users/usersService.mjs';
import { registerRbacRoutes } from '../users/rbacService.mjs';
import { registerMenuRoutes } from '../users/menuService.mjs';
import { registerCourseRoutes } from './courses.mjs';
import { registerClassRoutes } from './classes.mjs';
import { registerAttendanceRoutes } from './attendance.mjs';
import { registerLearnRoutes } from './learn.mjs';
import { registerStudioRoutes } from './studio.mjs';
import { registerVirtualClassroomRoutes } from './virtualClassroom.mjs';
import { registerStrictVideoRoutes } from './strictVideo.mjs';
import { registerCurriculaAndCohortRoutes } from './curriculaAndCohorts.mjs';
import { registerContentTreeAndSnapshotRoutes } from './contentTreeAndSnapshots.mjs';
import { registerBankRoutes } from './banks.mjs';
import { registerAssessmentAndAssignmentRoutes } from './assessmentsAndAssignments.mjs';
import { registerLeaveAndForumRoutes } from './leaveAndForums.mjs';
import { registerTrainingPrepRoutes } from './trainingPrep.mjs';
import { registerTimetableRoutes } from './timetableEngine.mjs';
import { registerTeachingHoursRoutes } from './teachingHours.mjs';
import { registerOutcomesAndMatrixRoutes } from './outcomesService.mjs';
import { registerOutcomeEvaluatorRoutes } from './outcomeEvaluator.mjs';
import { registerResourceCoreAndWorkflowRoutes } from './resourceCoreService.mjs';
import { registerLearningIntelligenceRoutes } from './learningIntelligence.mjs';
import { registerPersonalTeachingRoutes } from '../personal/index.mjs';
import { signQuestionMediaUrl } from './quizEngine.mjs';

const UNSIGNED_QUESTION_MEDIA_URL_RE = /^\/api\/v1\/teaching\/banks\/question-media\/([A-Za-z0-9_-]+)(?:\?st=[^&\s]+)?$/;

function signUnsignedQuestionMediaInPayload(value, secret, userId, seen = new WeakSet(), depth = 0) {
  if (!secret || !userId || value === null || value === undefined || depth > 24) return value;
  if (typeof value === 'string') {
    const m = value.match(UNSIGNED_QUESTION_MEDIA_URL_RE);
    return m ? signQuestionMediaUrl(secret, decodeURIComponent(m[1]), userId) : value;
  }
  if (typeof value !== 'object') return value;
  if (seen.has(value)) return value;
  seen.add(value);
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((item) => {
      const next = signUnsignedQuestionMediaInPayload(item, secret, userId, seen, depth + 1);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? out : value;
  }
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    return value;
  }
  let changed = false;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === 'canonical_url') {
      out[k] = v;
      continue;
    }
    const next = signUnsignedQuestionMediaInPayload(v, secret, userId, seen, depth + 1);
    if (next !== v) changed = true;
    out[k] = next;
  }
  return changed ? out : value;
}

export const TEACHING_PREFIX = '/api/v1/teaching';

export function createTeachingRouter({
  db,
  uploadsDir,
  storage,
  jwtSecret = resolveJwtSecret(),
  log,
}) {
  const store = storage || createStorageAdapter({ baseDir: uploadsDir, log });
  const routes = [];
  const route = (method, pattern, handler) => {
    const re = new RegExp(`^${TEACHING_PREFIX}${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`);
    routes.push({ method, re, handler });
  };
  registerDepartmentRoutes(route);
  registerTenantRoutes(route);
  registerUsersRoutes(route);
  registerRbacRoutes(route);
  registerMenuRoutes(route);
  registerCourseRoutes(route, { uploadsDir: store.baseDir, storage: store });
  registerClassRoutes(route);
  registerAttendanceRoutes(route);
  registerLearnRoutes(route, { jwtSecret });
  registerStudioRoutes(route, { uploadsDir: store.baseDir, storage: store, jwtSecret });
  registerVirtualClassroomRoutes(route, { jwtSecret });
  registerStrictVideoRoutes(route);
  registerCurriculaAndCohortRoutes(route);
  registerTrainingPrepRoutes(route);
  registerContentTreeAndSnapshotRoutes(route);
  registerBankRoutes(route, { uploadsDir: store.baseDir, storage: store, jwtSecret });
  registerAssessmentAndAssignmentRoutes(route, { storage: store, jwtSecret });
  registerLeaveAndForumRoutes(route);
  registerTimetableRoutes(route);
  registerTeachingHoursRoutes(route);
  registerOutcomesAndMatrixRoutes(route);
  registerOutcomeEvaluatorRoutes(route);
  registerResourceCoreAndWorkflowRoutes(route, { uploadsDir: store.baseDir, storage: store, jwtSecret });
  registerLearningIntelligenceRoutes(route);
  registerPersonalTeachingRoutes(route);

  /**
   * @returns {Promise<void>}
   */
  return async function handleTeaching({ req, method, pathname, url, body, bodyError, user, res, sendJson }) {
    let matched = null;
    let methodMismatch = false;
    for (const r of routes) {
      const m = pathname.match(r.re);
      if (!m) continue;
      if (r.method !== method && !(method === 'HEAD' && r.method === 'GET')) {
        methodMismatch = true;
        continue;
      }
      matched = { r, params: Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)])) };
      break;
    }
    if (!matched) {
      sendJson(res, methodMismatch ? 405 : 404, {
        detail: { code: methodMismatch ? 'METHOD_NOT_ALLOWED' : 'NOT_FOUND', message: 'Không tìm thấy chức năng yêu cầu.' },
      });
      return;
    }
    if (bodyError && ['POST', 'PUT', 'PATCH'].includes(method)) {
      sendJson(res, 400, { detail: { code: 'INVALID_JSON', message: 'Dữ liệu gửi lên không đúng định dạng JSON.' } });
      return;
    }

    let sent = false;
    const raw = (status, headers, payload) => {
      sent = true;
      const baseHeaders = res.__securityHeaders || buildSecurityAndCorsHeaders(req);
      res.writeHead(status, {
        ...baseHeaders,
        ...headers,
      });
      res.end(payload);
    };
    const finish = (out) => {
      if (sent || res.headersSent) return;
      const shouldSignMedia = Boolean(user?.id && jwtSecret && !pathname.endsWith('/export'));
      if (Array.isArray(out) && out.length === 2 && typeof out[0] === 'number') {
        const data = shouldSignMedia ? signUnsignedQuestionMediaInPayload(out[1], jwtSecret, user.id) : out[1];
        sendJson(res, out[0], { success: true, data });
      } else {
        const data = shouldSignMedia ? signUnsignedQuestionMediaInPayload(out, jwtSecret, user.id) : out;
        sendJson(res, 200, { success: true, data });
      }
    };
    const onError = (err) => {
      if (err instanceof ApiError) {
        sendJson(res, err.status, { detail: { code: err.code, message: err.message, ...err.extra } });
        return;
      }
      if (isUniqueViolation(err)) {
        sendJson(res, 409, { detail: { code: 'DUPLICATE', message: 'Dữ liệu bị trùng lặp.' } });
        return;
      }
      if (isForeignKeyViolation(err)) {
        sendJson(res, 409, { detail: { code: 'REFERENTIAL_INTEGRITY_CONFLICT', message: 'Dữ liệu đang được liên kết bởi bản ghi khác.' } });
        return;
      }
      if (isCheckViolation(err)) {
        sendJson(res, 422, { detail: { code: 'VALIDATION_ERROR', message: 'Giá trị dữ liệu không hợp lệ.' } });
        return;
      }
      log('ERROR', `[teaching] ${method} ${pathname}: ${err && err.stack ? err.stack : err}`);
      sendJson(res, 500, { detail: { code: 'INTERNAL_ERROR', message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại.' } });
    };

    try {
      const out = await matched.r.handler({ req, db, user, body, url, query: url.searchParams, params: matched.params, res, raw, log });
      finish(out);
    } catch (err) {
      onError(err);
    }
  };
}
