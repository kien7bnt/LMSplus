import { ApiHttpError, getActiveTenantId, getActiveWorkspaceId, getJwtToken } from '../api/elearningClient';

const BASE = '/api/v1/teaching';

async function req<T>(
  method: string,
  path: string,
  body?: unknown,
  opts: { guestId?: string | null; workspaceId?: string | null } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getJwtToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const tid = getActiveTenantId();
  if (tid) headers['X-Tenant-Id'] = tid;
  const wid = opts.workspaceId !== undefined ? opts.workspaceId : getActiveWorkspaceId();
  if (wid) headers['X-Workspace-Id'] = wid;
  if (opts.guestId) headers['X-Guest-Id'] = opts.guestId;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = payload?.detail || {};
    throw new ApiHttpError(
      res.status,
      detail.code || `HTTP_${res.status}`,
      detail.message || 'Không thực hiện được yêu cầu.',
      detail
    );
  }
  return (payload?.data !== undefined ? payload.data : payload) as T;
}

const qs = (p: Record<string, string | number | boolean | undefined | null>) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
};

export interface WorkspaceInfo {
  id: string;
  workspace_type: 'PERSONAL' | 'TEAM' | 'ORGANIZATION';
  name: string;
  slug: string | null;
  owner_user_id: string | null;
  tenant_id: string | null;
  member_role: string;
  is_active: boolean;
}

export interface PersonalLessonItem {
  id: string;
  workspace_id: string | null;
  code: string;
  title: string;
  description: string;
  objectives: string;
  thumbnail_url: string;
  subject_label: string;
  topic_label: string;
  level_label: string;
  skills: string[];
  tags: string[];
  instructor_notes: string;
  duration_minutes: number;
  publish_status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  working_draft_revision: number;
  published_version: number;
  is_favorite: boolean;
  usage_count: number;
  blocks_count: number;
  folder_id: string | null;
  folder_name?: string | null;
  archived_at: string | null;
  published_at: string | null;
  updated_at: string | null;
}

export interface PersonalLessonBlock {
  id: string;
  lesson_id?: string;
  schema_version?: string;
  block_type: string;
  sort_order?: number;
  status?: string;
  content: Record<string, unknown>;
}

export type SessionLifecycleStatus = 'DRAFT' | 'UNSCHEDULED' | 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'CANCELLED';

export interface FlexibleSessionItem {
  id: string;
  session_id: string;
  workspace_id: string | null;
  context_type: 'CLASS' | 'STANDALONE';
  audience_type: 'INDIVIDUAL' | 'GROUP' | 'WORKSHOP';
  lifecycle_status: SessionLifecycleStatus;
  student_group_id: string | null;
  group_name?: string | null;
  title: string;
  session_title: string;
  delivery_mode: 'OFFLINE' | 'ONLINE' | 'HYBRID';
  room_or_link: string;
  meeting_url: string;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  actual_start_at: string | null;
  actual_end_at: string | null;
  duration_minutes: number;
  join_code: string | null;
  join_policy: 'INVITE_ONLY' | 'CODE_REQUIRED' | 'REQUEST_APPROVAL' | 'OPEN';
  allow_guest: boolean;
  is_locked: boolean;
  post_session_access: 'SESSION_ONLY' | 'AFTER_SESSION' | 'UNTIL_DATE' | 'UNTIL_REVOKED';
  post_session_access_until: string | null;
  active_content_item_id: string | null;
  notes: string;
  instructor_name: string;
  items_count: number;
  completed_items_count: number;
  participants_count: number;
  online_count: number;
  planned_duration_minutes: number;
  created_at: string | null;
}

export interface SessionContentItem {
  id: string;
  session_id: string;
  item_type: 'LESSON' | 'QUIZ' | 'ASSIGNMENT' | 'EXAM' | 'VIDEO' | 'DOCUMENT' | 'LINK' | 'NOTE' | 'ACTIVITY';
  lesson_id: string | null;
  lesson_version_number: number | null;
  lesson_latest_version?: number | null;
  title: string;
  duration_minutes: number;
  sort_order: number;
  teaching_status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'SKIPPED' | 'DEFERRED';
  visibility_status: 'HIDDEN' | 'OPEN' | 'CLOSED';
  teacher_note?: string;
  content: Record<string, unknown>;
  blocks?: PersonalLessonBlock[];
}

export interface SessionParticipantItem {
  id: string;
  session_id: string;
  user_id: string | null;
  guest_id: string | null;
  participant_key: string;
  display_name: string;
  participant_role: 'HOST' | 'CO_TEACHER' | 'STUDENT' | 'GUEST';
  join_method: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REMOVED' | 'LEFT';
  attendance_status: 'NOT_MARKED' | 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
  is_online: boolean;
  joined_at: string | null;
  last_seen_at: string | null;
  left_at: string | null;
}

export interface PersonalStudentItem {
  id: string;
  student_id: string | null;
  display_name: string;
  email: string;
  phone: string;
  tags: string[];
  private_notes: string;
  status: 'ACTIVE' | 'ARCHIVED';
  sessions_count: number;
  avg_accuracy_pct: number | null;
  groups_count: number;
}

export interface StudentGroupItem {
  id: string;
  name: string;
  description: string;
  tags: string[];
  status: string;
  members_count: number;
  sessions_count: number;
}

export interface PersonalCourseItem {
  id: string;
  workspace_id: string | null;
  code: string;
  title: string;
  subject: string;
  description: string;
  objectives: string;
  status: string;
  classes_count: number;
  lessons_count: number;
  theory_periods: number;
  practice_periods: number;
  updated_at: string | null;
}

export interface PersonalClassItem {
  id: string;
  workspace_id: string | null;
  course_id: string | null;
  course_title: string | null;
  course_code: string | null;
  student_group_id: string | null;
  code: string;
  title: string;
  subject: string;
  description: string;
  schedule_text: string;
  room: string;
  delivery_mode: 'ONLINE' | 'OFFLINE' | 'HYBRID';
  max_students: number | null;
  student_count: number;
  sessions_count: number;
  start_date: string | null;
  end_date: string | null;
  status: string;
  updated_at: string | null;
}

export const personalApi = {
  // Workspaces
  listWorkspaces: () => req<{ items: WorkspaceInfo[]; has_personal_workspace: boolean; is_personal_teacher?: boolean }>('GET', '/workspaces'),
  activatePersonalWorkspace: (name?: string) => req<{ workspace: WorkspaceInfo }>('POST', '/workspaces/personal/activate', name ? { name } : {}),
  updateWorkspace: (id: string, body: { name?: string; settings?: Record<string, unknown> }) => req<{ workspace: WorkspaceInfo }>('PATCH', `/workspaces/${id}`, body),

  // Dashboard
  dashboard: () => req<{
    workspace: { id: string; name: string; workspace_type: string };
    stats: { active_students: number; sessions_this_month: number; taught_hours_this_month: number; live_count: number; unscheduled_count: number };
    live_sessions: FlexibleSessionItem[];
    today_sessions: FlexibleSessionItem[];
    unscheduled_sessions: FlexibleSessionItem[];
    recent_lessons: PersonalLessonItem[];
    students_needing_attention: Array<{ student_id: string; relationship_id: string | null; display_name: string; accuracy_pct: number; attempts: number; reason: string }>;
  }>('GET', '/personal/dashboard'),

  // Folders & Lessons
  listFolders: () => req<{ items: Array<{ id: string; name: string; parent_id: string | null; lessons_count: number }> }>('GET', '/personal/lesson-folders'),
  createFolder: (name: string) => req<{ id: string; name: string }>('POST', '/personal/lesson-folders', { name }),
  deleteFolder: (id: string) => req<{ deleted_id: string }>('DELETE', `/personal/lesson-folders/${id}`),

  listLessons: (p: { q?: string; folder_id?: string; subject?: string; level?: string; skill?: string; tag?: string; status?: string; favorite?: number; archived?: number; sort?: string } = {}) =>
    req<{ items: PersonalLessonItem[]; total: number; facets: { subjects: string[]; levels: string[]; skills: string[]; tags: string[] } }>('GET', `/personal/lessons${qs(p)}`),
  createLesson: (body: Record<string, unknown>) => req<PersonalLessonItem & { blocks: PersonalLessonBlock[] }>('POST', '/personal/lessons', body),
  getLesson: (id: string) => req<{
    lesson: PersonalLessonItem;
    blocks: PersonalLessonBlock[];
    versions: Array<{ id: string; version_number: number; published_by: string; published_at: string; change_note: string }>;
    usage_history: Array<{ content_item_id: string; session_id: string; lesson_version_number: number | null; session_title: string; lifecycle_status: string; learners_count: number; scheduled_start_at: string | null; actual_start_at: string | null }>;
    shares: Array<{ id: string; target_type: string; target_id: string; permission: string }>;
    capabilities: { can_edit: boolean };
  }>('GET', `/personal/lessons/${id}`),
  updateLesson: (id: string, body: Record<string, unknown>) => req<{ lesson: PersonalLessonItem }>('PATCH', `/personal/lessons/${id}`, body),
  saveLessonBlocks: (id: string, blocks: PersonalLessonBlock[]) => req<{ lesson_id: string; working_draft_revision: number; blocks: PersonalLessonBlock[] }>('PUT', `/personal/lessons/${id}/blocks`, { blocks }),
  publishLesson: (id: string, change_note?: string) => req<{ lesson: PersonalLessonItem; version: { version_number: number } }>('POST', `/personal/lessons/${id}/publish`, { change_note }),
  duplicateLesson: (id: string) => req<{ lesson: PersonalLessonItem }>('POST', `/personal/lessons/${id}/duplicate`, {}),
  shareLesson: (id: string, body: { target_type: string; target_id?: string; permission?: string }) => req<{ id: string; target_id: string }>('POST', `/personal/lessons/${id}/shares`, body),

  // Flexible Sessions & Teaching Room
  listSessions: (p: { lifecycle_status?: string; audience_type?: string; group_id?: string; from?: string; to?: string; q?: string; all_workspaces?: number } = {}) =>
    req<{ items: FlexibleSessionItem[]; total: number }>('GET', `/personal/sessions${qs(p)}`),
  instantSession: (body: Record<string, unknown> = {}) => req<{ session: FlexibleSessionItem; deduplicated: boolean }>('POST', '/personal/sessions/instant', body),
  createSession: (body: Record<string, unknown>) => req<{ session: FlexibleSessionItem; deduplicated: boolean }>('POST', '/personal/sessions', body),
  getSession: (id: string) => req<{
    session: FlexibleSessionItem;
    content_items: SessionContentItem[];
    participants: SessionParticipantItem[];
    notes: Array<{ id: string; note_type: string; body: string; student_id: string | null; created_at: string }>;
    progress: Array<{ id: string; content_item_id: string; participant_key: string; status: string; score: number | null; max_score: number | null; correct_count: number; total_count: number; updated_at: string }>;
    capabilities: { can_manage: boolean };
  }>('GET', `/personal/sessions/${id}`),
  updateSession: (id: string, body: Record<string, unknown>) => req<{ session: FlexibleSessionItem }>('PATCH', `/personal/sessions/${id}`, body),
  transitionSession: (id: string, target_status: SessionLifecycleStatus, extra: Record<string, unknown> = {}) =>
    req<{ session: FlexibleSessionItem; unfinished_items: Array<{ id: string; title: string; item_type: string; teaching_status: string; duration_minutes: number }> }>('POST', `/personal/sessions/${id}/transition`, { target_status, ...extra }),
  cloneSession: (id: string, body: Record<string, unknown> = {}) => req<{ session: FlexibleSessionItem }>('POST', `/personal/sessions/${id}/clone`, body),
  addSessionItems: (id: string, items: Array<Record<string, unknown>>) => req<{ added_ids: string[]; items: SessionContentItem[] }>('POST', `/personal/sessions/${id}/items`, { items }),
  reorderSessionItems: (id: string, item_ids: string[]) => req<{ items: SessionContentItem[] }>('PUT', `/personal/sessions/${id}/items/reorder`, { item_ids }),
  updateSessionItem: (id: string, itemId: string, body: Record<string, unknown>) => req<{ item: SessionContentItem }>('PATCH', `/personal/sessions/${id}/items/${itemId}`, body),
  deleteSessionItem: (id: string, itemId: string) => req<{ deleted_id: string }>('DELETE', `/personal/sessions/${id}/items/${itemId}`),
  setActiveItem: (id: string, content_item_id: string | null) => req<{ active_content_item_id: string | null }>('POST', `/personal/sessions/${id}/active-item`, { content_item_id }),
  carryOverItems: (id: string, body: { item_ids: string[]; target_session_id?: string | null; new_session_title?: string; scheduled_start_at?: string | null }) =>
    req<{ target_session_id: string; moved_count: number; skipped_count: number }>('POST', `/personal/sessions/${id}/carry-over`, body),
  addParticipant: (id: string, body: { display_name: string; user_id?: string | null }) => req<{ id: string }>('POST', `/personal/sessions/${id}/participants`, body),
  updateParticipant: (id: string, pid: string, body: { status?: string; attendance_status?: string; linked_user_id?: string | null }) =>
    req<{ participant: SessionParticipantItem }>('PATCH', `/personal/sessions/${id}/participants/${pid}`, body),
  addSessionNote: (id: string, body: { body: string; note_type?: 'PRIVATE_TEACHER' | 'SHARED_SUMMARY'; student_id?: string | null }) =>
    req<{ id: string }>('POST', `/personal/sessions/${id}/notes`, body),

  // Join by Code / QR / Guest
  previewJoinCode: (code: string) => req<{
    session_id: string; title: string; instructor_name: string; lifecycle_status: SessionLifecycleStatus;
    join_policy: string; allow_guest: boolean; is_locked: boolean; scheduled_start_at: string | null; delivery_mode: string;
  }>('GET', `/sessions/join/${encodeURIComponent(code)}`),
  joinByCode: (code: string, body: { display_name?: string; guest_id?: string; join_method?: string; invite_token?: string }) =>
    req<{ session_id: string; title: string; guest_id: string | null; participant_key: string; participant_status: string; lifecycle_status: string; join_code: string }>('POST', `/sessions/join/${encodeURIComponent(code)}`, body),
  liveView: (sessionId: string, guestId?: string | null) =>
    req<{
      session: { session_id: string; title: string; instructor_name: string; lifecycle_status: string; active_content_item_id: string | null; meeting_url: string; participant_status: string };
      content_items: SessionContentItem[];
      shared_notes: Array<{ id: string; body: string; created_at: string }>;
      my_progress: Array<{ id: string; content_item_id: string; status: string; score: number | null; max_score: number | null; correct_count: number; total_count: number }>;
    }>('GET', `/personal/sessions/${sessionId}/live-view${guestId ? `?guest_id=${encodeURIComponent(guestId)}` : ''}`, undefined, { guestId }),
  submitSessionItem: (sessionId: string, itemId: string, body: { answers?: Record<string, unknown>; time_spent_sec?: number; guest_id?: string | null }) =>
    req<{ progress_id: string; attempt_number: number; score: number | null; max_score: number | null; correct_count: number; total_count: number }>('POST', `/personal/sessions/${sessionId}/items/${itemId}/submit`, body, { guestId: body.guest_id }),
  leaveSession: (sessionId: string, guestId?: string | null) =>
    req<{ ok: boolean }>('POST', `/personal/sessions/${sessionId}/leave`, { guest_id: guestId || undefined }, { guestId }),

  // Students & Groups
  listStudents: (p: { q?: string; tag?: string; status?: string } = {}) => req<{ items: PersonalStudentItem[]; total: number }>('GET', `/personal/students${qs(p)}`),
  createStudent: (body: { display_name: string; email?: string; phone?: string; tags?: string[]; private_notes?: string }) =>
    req<{ student: PersonalStudentItem }>('POST', '/personal/students', body),
  getStudent: (id: string) => req<{
    student: PersonalStudentItem;
    sessions: Array<{ session_id: string; session_title: string; lifecycle_status: string; audience_type: string; scheduled_start_at: string | null; actual_start_at: string | null; attendance_status: string }>;
    assignments: Array<{ id: string; title: string; lesson_id: string | null; due_at: string | null; status: string; created_at: string }>;
    skills: Array<{ skill: string; total: number; correct: number; accuracy_pct: number | null; sufficiency: string }>;
    groups: Array<{ id: string; name: string }>;
  }>('GET', `/personal/students/${id}`),
  updateStudent: (id: string, body: Record<string, unknown>) => req<{ student: PersonalStudentItem }>('PATCH', `/personal/students/${id}`, body),

  listGroups: () => req<{ items: StudentGroupItem[] }>('GET', '/personal/groups'),
  createGroup: (body: { name: string; description?: string; tags?: string[] }) => req<{ group: StudentGroupItem }>('POST', '/personal/groups', body),
  getGroup: (id: string) => req<{
    group: StudentGroupItem;
    members: Array<{ id: string; relationship_id: string | null; user_id: string | null; display_name: string; email: string | null }>;
    sessions: Array<{ session_id: string; session_title: string; lifecycle_status: string; scheduled_start_at: string | null; actual_start_at: string | null; duration_minutes: number; join_code: string | null }>;
    assignments: Array<{ id: string; title: string; due_at: string | null; status: string }>;
  }>('GET', `/personal/groups/${id}`),
  addGroupMember: (id: string, body: { relationship_id?: string; display_name?: string; email?: string }) =>
    req<{ members: Array<{ id: string; display_name: string }> }>('POST', `/personal/groups/${id}/members`, body),
  removeGroupMember: (id: string, memberId: string) => req<{ deleted_id: string }>('DELETE', `/personal/groups/${id}/members/${memberId}`),

  assignDirect: (body: { target_type: 'STUDENT' | 'GROUP' | 'SESSION'; target_id: string; lesson_id?: string | null; title?: string; instructions?: string; due_at?: string | null; access_policy?: string }) =>
    req<{ id: string }>('POST', '/personal/assignments', body),

  // Personal Subjects/Courses & Classes
  listCourses: (p: { q?: string; archived?: number } = {}) =>
    req<{ items: PersonalCourseItem[]; total: number }>('GET', `/personal/courses${qs(p)}`),
  createCourse: (body: Record<string, unknown>) => req<{ course: PersonalCourseItem }>('POST', '/personal/courses', body),
  updateCourse: (id: string, body: Record<string, unknown>) => req<{ course: PersonalCourseItem }>('PATCH', `/personal/courses/${id}`, body),
  deleteCourse: (id: string) => req<{ deleted_id?: string; archived_id?: string; message?: string }>('DELETE', `/personal/courses/${id}`),

  listClasses: (p: { course_id?: string; q?: string } = {}) =>
    req<{ items: PersonalClassItem[]; total: number }>('GET', `/personal/classes${qs(p)}`),
  createClass: (body: Record<string, unknown>) => req<{ class_item: PersonalClassItem }>('POST', '/personal/classes', body),
  getClass: (id: string) => req<{
    class_item: PersonalClassItem;
    course: { id: string; code: string; title: string; subject: string } | null;
    members: Array<{ id: string; display_name: string; email: string | null }>;
    sessions: Array<{ session_id: string; session_title: string; lifecycle_status: string; scheduled_start_at: string | null; actual_start_at: string | null; duration_minutes: number; join_code: string | null }>;
  }>('GET', `/personal/classes/${id}`),
  updateClass: (id: string, body: Record<string, unknown>) => req<{ class_item: PersonalClassItem }>('PATCH', `/personal/classes/${id}`, body),
  deleteClass: (id: string) => req<{ deleted_id?: string; archived_id?: string; message?: string }>('DELETE', `/personal/classes/${id}`),
  addClassStudent: (id: string, body: { relationship_id?: string; display_name?: string; email?: string }) =>
    req<{ members: Array<{ id: string; display_name: string; email: string | null }>; student_count: number }>('POST', `/personal/classes/${id}/students`, body),
  removeClassStudent: (id: string, memberId: string) =>
    req<{ deleted_id: string }>('DELETE', `/personal/classes/${id}/students/${memberId}`),
  launchClassSession: (id: string, body: Record<string, unknown> = {}) =>
    req<{ session: FlexibleSessionItem }>('POST', `/personal/classes/${id}/sessions`, body),

  // Learning Intelligence
  intelligence: (p: { student_id?: string; group_id?: string; session_id?: string; lesson_id?: string; skill?: string } = {}) =>
    req<{
      summary: { total_activities: number; scored_attempts: number; overall_accuracy_pct: number | null; sufficiency: { key: string; label: string }; unique_learners: number; unique_sessions: number };
      skills: Array<{ skill: string; attempts: number; correct: number; accuracy_pct: number; avg_time_sec: number; sufficiency: { key: string; label: string }; status: string }>;
      lesson_effectiveness: Array<{ lesson_id: string; lesson_title: string; version_number: number | null; learners_count: number; sessions_count: number; attempts: number; accuracy_pct: number | null; completions: number; avg_time_sec: number }>;
      recommendation: {
        has_recommendation: boolean;
        title: string | null;
        items: Array<{ lesson_id: string; title: string; skill: string; duration_minutes: number; reason: string; sufficiency: { key: string; label: string } }>;
        total_duration_minutes: number;
        data_note: string | null;
      };
    }>('GET', `/personal/intelligence/overview${qs(p)}`),
  createSessionFromRecommendation: (body: { title: string; lesson_ids: string[]; student_group_id?: string | null; scheduled_start_at?: string | null; reason?: string }) =>
    req<{ session: FlexibleSessionItem }>('POST', '/personal/intelligence/create-session', body),

  // Student personal hub
  studentOverview: () => req<{
    live_sessions: FlexibleSessionItem[];
    upcoming_sessions: FlexibleSessionItem[];
    past_sessions: FlexibleSessionItem[];
    direct_assignments: Array<{ id: string; title: string; teacher_name: string; lesson_id: string | null; lesson_title: string | null; due_at: string | null; instructions: string; created_at: string }>;
  }>('GET', '/learn/personal/overview'),
};
