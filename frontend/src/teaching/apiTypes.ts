/**
 * LMSPLUS — Shared TypeScript Domain Types for Teaching & Master LMS API.
 * Tách khỏi teaching/api.ts ở Phase 2 để giảm kích thước module và dùng chung an toàn.
 */

export type CourseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED' | 'INACTIVE';
export type ClassStatus = 'DRAFT' | 'UPCOMING' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'ARCHIVED';
export type DeliveryMode = 'OFFLINE' | 'ONLINE' | 'HYBRID';
export type AttendanceStatus = 'PRESENT' | 'LATE' | 'EXCUSED_ABSENCE' | 'UNEXCUSED_ABSENCE';
export type LessonStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type CompletionRule = 'MANUAL' | 'REVIEW_CORRECT' | 'VIDEO_AND_QUIZ';

export type QuestionType =
  | 'SINGLE_CHOICE'
  | 'MULTIPLE_CHOICE'
  | 'TRUE_FALSE'
  | 'FILL_BLANK'
  | 'SHORT_ANSWER'
  | 'ORDERING'
  | 'MATCHING'
  | 'QUESTION_GROUP';

export type MarkerBehavior = 'PAUSE_AND_ASK' | 'PAUSE_OPTIONAL' | 'INFO_ONLY';
export type QuizKind = 'PRE_LESSON' | 'MID_LESSON' | 'POST_LESSON' | 'QUICK_CHECK' | 'PRACTICE';

export interface Paged<T> {
  items: T[];
  page: number;
  page_size: number;
  total: number;
}

export interface AttendancePolicy {
  late_counts_as_present: boolean;
  excused_in_denominator: boolean;
  warning_threshold_pct: number;
  formula_text: string;
}

export interface TeachingMe {
  user: {
    id: string;
    code?: string;
    full_name: string;
    email: string;
    roles: string[];
    effective_roles?: string[];
    role_labels?: Record<string, string>;
    permissions?: string[];
    department_id: string | null;
    department_ids?: string[];
    memberships?: DepartmentMembershipItem[];
  };
  can_create_course: boolean;
  can_create_class: boolean;
  can_pick_instructor: boolean;
  instructor_can_manage_roster: boolean;
  attendance_policy: AttendancePolicy;
}

export interface Course {
  id: string;
  code: string;
  title: string;
  description: string;
  thumbnail_url: string;
  subject: string;
  objectives: string;
  target_audience: string;
  prerequisites: string;
  intro: string;
  status: CourseStatus;
  instructor_id: string;
  instructor_name: string;
  author_instructor_ids?: string[];
  author_instructors?: Array<{ id: string; code: string; full_name: string }>;
  teaching_instructors?: Array<{ id: string; code: string; full_name: string }>;
  can_manage?: boolean;
  can_delete?: boolean;
  department_id: string;
  department_name?: string;
  owner_department_id?: string | null;
  co_teaching_department_ids?: string[];
  consumer_department_ids?: string[];
  department_relations?: CourseDepartmentRelationItem[];
  lifecycle_status?: LifecycleStatus;
  version_code?: string;
  published_version_id?: string | null;
  draft_source_version_id?: string | null;
  chapters_count: number;
  lessons_count: number;
  classes_count: number;
  created_at: string | null;
  updated_at: string | null;
}

export interface OutlineLesson {
  id: string;
  title: string;
  description: string;
  duration_minutes: number;
  publish_status: LessonStatus;
  published_version: number;
  has_unpublished_changes: boolean;
  completion_rule: CompletionRule;
  sort_order: number;
  min_video_watch_pct?: number;
  require_video_quizzes?: boolean;
  blocks_count?: number;
  video_markers_count?: number;
  warnings?: string[];
  class_publish_status?: 'DRAFT' | 'PUBLISHED' | 'INHERITED_ONLY';
  custom_blocks_count?: number;
  custom_markers_count?: number;
  has_class_note?: boolean;
}

export type EnrollmentSource = 'ACADEMIC_ASSIGNED' | 'COHORT_SYNCED' | 'MAKEUP' | 'RETAKE' | 'SUPPLEMENTAL';

export interface CourseTopicSummary {
  id: string;
  course_id: string;
  code: string;
  title: string;
  description: string;
  sort_order: number;
  status: LessonStatus;
}

export interface OutlineChapter {
  id: string;
  topic_id?: string | null;
  code?: string;
  title: string;
  description: string;
  status: LessonStatus;
  sort_order: number;
  lessons: OutlineLesson[];
}

export interface CourseDetail extends Course {
  topics?: CourseTopicSummary[];
  versions_count?: number;
  outline: OutlineChapter[];
  classes: Array<{ id: string; code: string; title: string; status: ClassStatus; student_count: number }>;
  resources_count: number;
  capabilities: { can_manage: boolean; can_delete?: boolean; can_edit_draft: boolean; can_duplicate: boolean };
}

export interface CourseStats {
  published_lessons: number;
  total_students: number;
  classes: Array<{ id: string; code: string; title: string; students: number }>;
  lessons: Array<{ lesson_id: string; title: string; completed_count: number }>;
}

export type BlockType =
  | 'heading'
  | 'paragraph'
  | 'image'
  | 'video'
  | 'youtube'
  | 'pdf'
  | 'file'
  | 'table'
  | 'math'
  | 'code'
  | 'quote'
  | 'callout'
  | 'link'
  | 'quiz'
  | 'assignment'
  | 'embed'
  | 'divider'
  | 'tabs'
  | 'audio'
  | 'worked_example'
  | 'shared_block'
  | 'collapsible'
  | 'review_question'
  | 'assignment_link'
  | 'inline_mcq'
  | 'step_by_step_solution'
  | 'code_block';

export type BlockVisibility = 'ALL' | 'INSTRUCTOR_ONLY' | 'STUDENT_ONLY' | 'HIDDEN';
export type BlockWidth = 'FULL' | 'WIDE' | 'MEDIUM' | 'NARROW';
export type BlockAlign = 'LEFT' | 'CENTER' | 'RIGHT';
export type BlockSpacing = 'NORMAL' | 'COMPACT' | 'RELAXED';
export type BlockBorderStyle = 'NONE' | 'SUBTLE' | 'CARD' | 'HIGHLIGHT';

export interface BlockDisplayConfig {
  visibility?: BlockVisibility;
  width?: BlockWidth;
  align?: BlockAlign;
  spacing?: BlockSpacing;
  border?: BlockBorderStyle;
  collapsible?: boolean;
  default_collapsed?: boolean;
  highlight?: boolean;
  hidden?: boolean;
}

export interface TabBlockItem {
  id: string;
  label: string;
  content_type?: 'text' | 'code';
  language?: string;
  content: string;
}

export interface SharedContentBlockItem {
  id: string;
  course_id: string;
  title: string;
  summary: string;
  body: string;
  content_format: 'TEXT' | 'CALLOUT' | 'CODE';
  callout_variant: string;
  code_language: string;
  version: number;
  usage_count: number;
  created_by?: string | null;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LessonBlockContent {
  id?: string;
  label?: string;
  title?: string;
  text?: string;
  caption?: string;
  alt?: string;
  cite?: string;
  description?: string;
  instructions?: string;
  variant?: 'learning_objective' | 'definition' | 'remember' | 'note' | 'warning' | 'exam_tip' | 'summary' | string;
  level?: 2 | 3 | number;
  url?: string;
  direct_url?: string;
  embed_url?: string;
  stream_url?: string;
  thumbnail_url?: string;
  video_id?: string;
  resource_id?: string;
  source_type?: 'UPLOAD' | 'YOUTUBE' | 'DIRECT_URL' | string;
  provider?: string;
  start_seconds?: number;
  duration_seconds?: number;
  height?: number;
  allow_download?: boolean;
  allow_seeking_ahead?: boolean;
  has_header?: boolean;
  rows?: string[][];
  latex?: string;
  code?: string;
  language?: string;
  question?: string;
  prompt?: string;
  options?: Array<{ id?: string; text?: string; is_correct?: boolean; feedback?: string }>;
  quiz_kind?: QuizKind;
  pass_score_pct?: number;
  max_attempts?: number;
  is_required?: boolean;
  show_answer_after_submit?: boolean;
  show_explanation?: boolean;
  questions?: QuestionSpec[];
  due_at?: string;
  max_score?: number;
  submission_type?: 'TEXT' | 'FILE' | 'LINK' | 'MIXED' | 'BOTH' | string;
  problem?: string;
  steps?: Array<{ title?: string; explanation?: string }>;
  style?: 'solid' | 'dashed' | 'dotted' | string;
  tabs?: TabBlockItem[];
  transcript?: string;
  button_label?: string;
  hide_label?: string;
  final_answer?: string;
  shared_block_id?: string;
  resolved?: {
    id: string;
    title: string;
    summary: string;
    body: string;
    content_format: 'TEXT' | 'CALLOUT' | 'CODE';
    callout_variant: string;
    code_language: string;
    version: number;
    updated_at: string | null;
    missing?: boolean;
  };
  body?: string;
  default_open?: boolean;
  lessons?: Array<{ lesson_id?: string; id?: string; title?: string; note?: string; description?: string }>;
  display?: BlockDisplayConfig;
  [key: string]: unknown;
}

export interface LessonBlock {
  id: string;
  block_type: BlockType;
  sort_order?: number;
  anchor_block_id?: string | null;
  origin?: 'INHERITED' | 'CLASS_CUSTOM';
  is_published?: boolean;
  content: LessonBlockContent;
}

export type QuestionMediaType = 'text' | 'image' | 'audio' | 'video';

export interface QuestionMediaItem {
  url: string;
  media_type?: QuestionMediaType;
  caption?: string;
}

export interface MatchingItemSpec {
  id: string;
  text: string;
  media_url?: string | null;
  media_type?: QuestionMediaType;
}

export interface MatchingPairSpec {
  left_id: string;
  right_id: string;
}

export interface FillBlankItemSpec {
  index: number;
  acceptable_answers: string[];
}

export interface QuestionOptionSpec {
  id: string;
  text: string;
  is_correct?: boolean;
  feedback?: string;
  media_url?: string | null;
  media_type?: QuestionMediaType;
}

export interface QuestionSpec {
  id?: string;
  question_id?: string | null;
  question_type: QuestionType;
  prompt: string;
  options?: QuestionOptionSpec[];
  media_url?: string | null;
  media_type?: QuestionMediaType;
  media_items?: QuestionMediaItem[];
  group_title?: string;
  child_questions?: QuestionSpec[];
  blank_count?: number;
  ordering_items?: string[];
  matching_data?: {
    left_items: MatchingItemSpec[];
    right_items: MatchingItemSpec[];
    correct_pairs?: MatchingPairSpec[];
  };
  answer_key?: {
    correct_option_ids?: string[];
    boolean_answer?: boolean;
    accepted_texts?: string[];
    blanks?: FillBlankItemSpec[];
    case_sensitive?: boolean;
    keywords?: string[];
    sample_answer?: string;
    manual_review?: boolean;
    ordering_items?: string[];
    correct_sentence?: string;
    left_items?: MatchingItemSpec[];
    right_items?: MatchingItemSpec[];
    correct_pairs?: MatchingPairSpec[];
    group_title?: string;
    child_count?: number;
  };
  points?: number;
  explanation?: string;
  correct_feedback?: string;
  wrong_feedback?: string;
}

export type QuestionDifficulty = 'EASY' | 'MEDIUM' | 'HARD' | 'VERY_HARD';

export interface QuestionBankItem extends QuestionSpec {
  id: string;
  course_id: string | null;
  subject: string;
  difficulty: QuestionDifficulty;
  tags: string[];
  outcomes?: Array<{ id: string; code: string; title: string; name: string; eval_method?: OutcomeEvalMethod | null }>;
  outcome_ids?: string[];
  updated_at: string;
}

export interface VideoQuizMarker {
  id: string;
  lesson_id?: string;
  class_id?: string | null;
  origin?: 'INHERITED' | 'CLASS_CUSTOM';
  block_id: string;
  timestamp_sec: number;
  sort_order?: number;
  behavior: MarkerBehavior;
  title: string;
  info_body?: string;
  question_id?: string | null;
  question: QuestionSpec | null;
  is_required: boolean;
  allow_skip: boolean;
  max_attempts: number;
  show_answer_after_submit: boolean;
  show_explanation: boolean;
  allow_review: boolean;
  save_to_bank?: boolean;
  updated_at?: string;
}

export interface StudentVideoMarker {
  id: string;
  block_id: string;
  origin: 'INHERITED' | 'CLASS_CUSTOM';
  timestamp_sec: number;
  sort_order: number;
  behavior: MarkerBehavior;
  title: string;
  info_body: string;
  is_required: boolean;
  allow_skip: boolean;
  max_attempts: number;
  allow_review: boolean;
  question: {
    id: string;
    question_id: string | null;
    question_type: QuestionType;
    prompt: string;
    points: number;
    options: Array<{ id: string; text: string; is_correct?: boolean }>;
    correct_answer?: Record<string, unknown>;
    explanation?: string;
  } | null;
  learner_state: {
    completed: boolean;
    attempts_used: number;
    is_correct: boolean;
    best_points: number;
    can_retry: boolean;
    last_response: Record<string, unknown> | null;
    last_feedback: string;
  };
}

export interface VideoWatchProgress {
  last_position_sec: number;
  max_watched_sec: number;
  watched_seconds: number;
  unique_watched_sec?: number;
  max_contiguous_watched_sec?: number;
  watched_intervals?: Array<[number, number]>;
  duration_sec: number;
  watch_pct: number;
  required_pct?: number;
  strict_mode?: boolean;
  is_completed: boolean;
}

export interface QuizBlockState {
  attempts_used: number;
  max_attempts: number;
  can_retry: boolean;
  passed: boolean;
  best_score_pct: number;
  earned_points: number;
  max_points: number;
  last_feedback: Record<string, unknown> | null;
}

export interface MarkerSubmitResult {
  deduplicated: boolean;
  submission_id?: string;
  attempt_number?: number;
  is_correct: boolean;
  grading_status?: 'GRADED' | 'PENDING_REVIEW';
  earned_points?: number;
  max_points?: number;
  max_attempts?: number;
  can_retry: boolean;
  can_continue: boolean;
  feedback: string;
  explanation?: string;
  correct_answer?: Record<string, unknown>;
}

export interface QuizSubmitResult {
  deduplicated: boolean;
  submission_id: string;
  attempt_number: number;
  is_correct: boolean;
  earned_points: number;
  max_points: number;
  score_pct: number;
  pass_score_pct: number;
  passed: boolean;
  max_attempts: number;
  can_retry: boolean;
  items: Array<{
    question_id: string;
    is_correct: boolean;
    grading_status: string;
    earned_points: number;
    max_points: number;
    feedback: string;
    explanation?: string;
    correct_answer?: Record<string, unknown>;
  }>;
}

export interface LessonLinkedAssetItem {
  link_id: string;
  asset_id: string;
  asset_code?: string;
  bank_scope: BankScope;
  asset_kind: AssetKind;
  resource_role?: ResourceRole;
  usage_type?: 'MANDATORY' | 'REFERENCE';
  title: string;
  description?: string;
  workflow_status: AssetWorkflowStatus;
  version_number?: number;
  resource_id?: string | null;
  resource_type?: string | null;
  url?: string | null;
  file_name?: string | null;
  assignment_bank_item_id?: string | null;
  submission_type?: AssignmentSubmissionType | null;
  max_score?: number | null;
  question_id?: string | null;
  question_type?: QuestionType | null;
  difficulty?: QuestionDifficulty | null;
  points?: number | null;
  paper_set_id?: string | null;
  paper_set_code?: string | null;
  legacy_table?: string | null;
  total_questions?: number | null;
  total_points?: number | null;
  duration_minutes?: number | null;
}

export interface LessonLinkedAssignmentItem {
  id: string;
  title: string;
  submission_type: AssignmentSubmissionType;
  max_score: number;
  due_at: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'CLOSED';
  is_mandatory: boolean;
}

export interface LessonLinkedExamItem {
  id: string;
  title: string;
  time_limit_minutes: number;
  max_attempts: number;
  pass_score_pct: number;
  open_at: string | null;
  close_at: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'CLOSED';
  outcomes?: Array<{ id: string; code: string; title: string; name: string; eval_method?: OutcomeEvalMethod | null }>;
  outcome_ids?: string[];
  question_count: number;
}

export interface LessonEditorData {
  id: string;
  title: string;
  description: string;
  objectives: string;
  duration_minutes: number;
  completion_rule: CompletionRule;
  min_video_watch_pct: number;
  require_video_quizzes: boolean;
  publish_status: LessonStatus;
  published_version: number;
  published_at: string | null;
  updated_at: string | null;
  revision: number;
  chapter: { id: string; title: string };
  course: { id: string; code: string; title: string; status: CourseStatus; classes_using: number };
  blocks: LessonBlock[];
  video_markers: VideoQuizMarker[];
  linked_assets?: LessonLinkedAssetItem[];
  lesson_assignments?: LessonLinkedAssignmentItem[];
  lesson_exams?: LessonLinkedExamItem[];
  capabilities: { can_edit: boolean; can_publish: boolean };
}

export interface Resource {
  id: string;
  course_id?: string;
  class_id?: string | null;
  lesson_id?: string | null;
  title: string;
  description?: string;
  visibility?: 'ENROLLED' | 'INSTRUCTOR_ONLY';
  resource_type: 'LINK' | 'FILE' | 'VIDEO' | 'PDF';
  url: string | null;
  stream_url?: string | null;
  file_name: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  duration_seconds?: number | null;
  thumbnail_url?: string;
  processing_status?: 'UPLOADING' | 'PROCESSING' | 'READY' | 'FAILED';
  available?: boolean;
  created_by_name: string | null;
  created_at: string;
}

export interface StudioCourseData {
  mode: 'COURSE';
  course: {
    id: string;
    code: string;
    title: string;
    subject: string;
    status: CourseStatus;
    description: string;
    objectives: string;
  };
  outline: OutlineChapter[];
  resources: Resource[];
  wiki_pages?: WikiPageItem[];
  question_bank_count: number;
  classes_using: Array<{ id: string; code: string; title: string; status: ClassStatus; student_count: number }>;
  capabilities: {
    can_manage: boolean;
    can_edit_draft: boolean;
    can_publish: boolean;
    can_duplicate: boolean;
  };
}

export interface StudioClassData {
  mode: 'CLASS';
  class: { id: string; code: string; title: string; status: ClassStatus };
  course: { id: string; code: string; title: string; status: CourseStatus };
  outline: OutlineChapter[];
  resources: Resource[];
  wiki_pages?: WikiPageItem[];
  capabilities: {
    can_edit_class_content: boolean;
    can_publish_class_content: boolean;
    can_open_canonical_course: boolean;
  };
}

export interface StudioClassLessonData {
  mode: 'CLASS';
  class: { id: string; code: string; title: string };
  course: { id: string; code: string; title: string };
  chapter: { id: string; title: string };
  lesson: {
    id: string;
    title: string;
    description: string;
    objectives: string;
    duration_minutes: number;
    published_version: number;
  };
  inherited_blocks: LessonBlock[];
  inherited_markers: VideoQuizMarker[];
  custom: {
    instructor_note: string;
    custom_objectives: string;
    publish_status: 'DRAFT' | 'PUBLISHED';
    revision: number;
    published_at: string | null;
  };
  custom_blocks: LessonBlock[];
  custom_markers: VideoQuizMarker[];
  linked_assets?: LessonLinkedAssetItem[];
  lesson_assignments?: LessonLinkedAssignmentItem[];
  lesson_exams?: LessonLinkedExamItem[];
  capabilities: {
    can_edit: boolean;
    can_publish: boolean;
    can_open_canonical_course: boolean;
  };
}

export interface LessonVersionItem {
  id: string;
  version_number: number;
  published_by: string;
  published_at: string;
  change_note: string;
  blocks_count: number;
  markers_count: number;
}

export interface VideoLinkValidation {
  source_type: 'YOUTUBE' | 'DIRECT_URL';
  video_id?: string;
  start_seconds?: number;
  embed_url?: string;
  watch_url?: string;
  thumbnail_url?: string;
  direct_url?: string;
  host?: string;
  embeddable: boolean | null;
  title: string;
  author_name?: string;
  check_message: string;
}

export interface ClassQuizAnalytics {
  lesson_id: string;
  markers_total: number;
  students: Array<{
    student_id: string;
    code: string;
    full_name: string;
    lesson_status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
    video_watch_pct: number;
    watched_seconds: number;
    markers_answered: number;
    markers_total: number;
    earned_points: number;
    max_points: number;
  }>;
}

export interface YouTubeCheck {
  video_id: string;
  start_seconds: number;
  embed_url: string;
  watch_url: string;
  thumbnail_url: string;
  embeddable: boolean | null;
  title: string;
  author_name: string;
  check_message: string;
}

export interface StaffMember {
  id: string;
  code: string;
  full_name: string;
  email: string;
  assignment_id: string;
  staff_role: 'PRIMARY_INSTRUCTOR' | 'CO_INSTRUCTOR' | 'TEACHING_ASSISTANT';
  permissions: { can_manage_materials?: boolean; can_take_attendance?: boolean };
}

export interface SessionSummary {
  id: string;
  class_id: string;
  class_code: string;
  class_title?: string;
  title: string;
  teaching_content?: string;
  delivery_mode?: DeliveryMode;
  live_status?: 'NOT_STARTED' | 'LIVE' | 'ENDED';
  live_started_at?: string | null;
  live_ended_at?: string | null;
  attendance_sync_status?: VirtualSyncStatus;
  virtual_room?: VirtualRoomSummary | null;
  start_at: string;
  end_at: string;
  room_or_link: string;
  session_status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
  cancel_reason: string;
  instructor_name: string;
  attendance_state: 'NOT_STARTED' | 'NEEDS_ATTENDANCE' | 'SAVED' | 'LOCKED' | 'CANCELLED';
  attendance_saved_at: string | null;
  attendance_locked_at: string | null;
  counts: Partial<Record<AttendanceStatus, number>>;
  marked_count: number;
  roster_size: number | null;
  confirmation_status: string;
  confirmation_deadline_at: string;
  confirmed_at: string | null;
  is_late_confirmation: boolean;
}

export type VirtualProviderType = 'ZOOM' | 'GOOGLE_MEET' | 'MICROSOFT_TEAMS' | 'EXTERNAL';
export type VirtualAttendanceStatus = 'PRESENT' | 'LATE' | 'PARTIAL' | 'ABSENT' | 'EXCUSED' | 'UNKNOWN' | 'MANUAL_REVIEW';
export type VirtualSyncStatus = 'IDLE' | 'WAITING_PROVIDER_DATA' | 'SYNCING' | 'ATTENDANCE_CALCULATED' | 'NEEDS_REVIEW' | 'CONFIRMED';

export interface VirtualRoomSummary {
  id: string;
  provider: VirtualProviderType;
  external_platform_name: string;
  creation_mode: 'AUTO_API' | 'MANUAL_LINK' | 'REUSED_ROOM';
  is_sandbox_room?: boolean;
  provider_mode?: string;
  is_recurring_room: boolean;
  room_title: string;
  external_meeting_id: string | null;
  join_url: string;
  has_passcode: boolean;
  room_status: string;
  live_status: 'NOT_STARTED' | 'LIVE' | 'ENDED';
  live_started_at: string | null;
  live_ended_at: string | null;
  attendance_sync_status: VirtualSyncStatus;
  supports_auto_sync: boolean;
  sync_notice: string | null;
  current_in_room: number;
  total_joined: number;
  matched_students: number;
  unknown_count: number;
}

export interface VirtualProviderConfig {
  provider: VirtualProviderType;
  display_name: string;
  auth_mode: string;
  account_id: string;
  client_id: string;
  organizer_user_id?: string;
  has_client_secret: boolean;
  masked_client_secret: string;
  has_webhook_secret: boolean;
  masked_webhook_secret: string;
  scopes: string[];
  capabilities: Record<string, boolean>;
  connection_status: string;
  last_verified_at: string | null;
  status_message: string;
  webhook_endpoint: string;
  updated_at: string;
}

export interface VirtualParticipantSession {
  id: string;
  external_participant_id: string | null;
  participant_email: string | null;
  display_name: string;
  matched_student_id: string | null;
  matched_student_code: string | null;
  matched_student_name: string | null;
  identity_match_method: string;
  join_at: string;
  leave_at: string | null;
  duration_sec: number;
  duration_minutes: number;
  is_currently_in_room: boolean;
  device_info: string | null;
  source: string;
}

export interface VirtualMergedInterval {
  start_at: string;
  end_at: string;
  durationSec: number;
}

export interface VirtualAttendanceRow {
  index: number;
  student_id: string;
  code: string;
  full_name: string;
  email: string;
  first_join_at: string | null;
  last_leave_at: string | null;
  raw_sessions_count: number;
  raw_sessions: VirtualParticipantSession[];
  merged_intervals: VirtualMergedInterval[];
  total_duration_sec: number;
  total_duration_minutes: number;
  valid_duration_sec: number;
  valid_duration_minutes: number;
  attendance_ratio_pct: number;
  late_minutes: number;
  calculated_status: VirtualAttendanceStatus;
  final_status: VirtualAttendanceStatus;
  identity_match_method: string;
  is_manually_adjusted: boolean;
  adjustment_reason: string | null;
  adjusted_by_name: string | null;
  adjusted_at: string | null;
}

export interface VirtualAttendanceRules {
  late_grace_minutes: number;
  min_duration_minutes: number;
  min_attendance_pct: number;
  min_valid_seconds: number;
  attendance_window_start_at: string;
  attendance_window_end_at: string;
  window_duration_sec: number;
  window_duration_minutes: number;
  allow_instructor_adjustment: boolean;
}

export interface VirtualSessionDetail {
  session: {
    id: string;
    class_id: string;
    class_code: string;
    class_title: string;
    subject: string;
    title: string;
    teaching_content: string;
    instructor_name: string;
    start_at: string;
    end_at: string;
    delivery_mode: DeliveryMode;
    session_status: string;
    live_status: 'NOT_STARTED' | 'LIVE' | 'ENDED';
    live_started_at: string | null;
    live_ended_at: string | null;
    attendance_sync_status: VirtualSyncStatus;
    attendance_saved_at: string | null;
    attendance_locked_at: string | null;
  };
  room: {
    id: string;
    provider: VirtualProviderType;
    external_platform_name: string;
    creation_mode: string;
    is_sandbox_room?: boolean;
    provider_mode?: string;
    is_recurring_room: boolean;
    room_title: string;
    external_meeting_id: string | null;
    raw_meeting_id: string | null;
    join_url: string;
    passcode: string | null;
    has_host_start_url: boolean;
    room_status: string;
    supports_auto_sync: boolean;
    sync_notice: string | null;
    provider_metadata: Record<string, unknown>;
    updated_at: string;
  } | null;
  live_stats: {
    roster_size: number;
    current_in_room: number | null;
    total_unique_joined: number | null;
    matched_students_count: number | null;
    unknown_participants_count: number | null;
    status_counts: Record<VirtualAttendanceStatus, number>;
  };
  rules: VirtualAttendanceRules;
  participant_sessions: VirtualParticipantSession[];
  unknown_participants: VirtualParticipantSession[];
  attendance_rows: VirtualAttendanceRow[];
  capabilities: {
    can_manage_room: boolean;
    can_start_host: boolean;
    can_sync_attendance: boolean;
    can_adjust_attendance: boolean;
    can_confirm_attendance: boolean;
    can_lock_attendance: boolean;
    provider_live_api?: {
      ZOOM: boolean;
      GOOGLE_MEET: boolean;
      MICROSOFT_TEAMS?: boolean;
    };
  };
}

export interface VirtualJoinResult {
  session_id: string;
  session_title: string;
  class_code: string;
  class_title: string;
  provider: VirtualProviderType;
  external_platform_name: string;
  external_meeting_id: string | null;
  join_url: string;
  is_sandbox_room?: boolean;
  passcode: string | null;
  registrant_id: string | null;
  lms_join_token: string | null;
  verified_identity: {
    user_id: string;
    code: string;
    full_name: string;
    email: string;
  };
  supports_auto_sync: boolean;
  sync_notice: string | null;
}

export interface VirtualAttendanceHistory {
  adjustments: Array<{
    id: string;
    session_id: string;
    student_id: string | null;
    student_code?: string | null;
    student_name?: string | null;
    action_type: string;
    previous_status: string | null;
    new_status: string;
    reason: string;
    actor_id: string;
    actor_name: string;
    created_at: string;
  }>;
  sync_jobs: Array<{
    id: string;
    provider: string;
    trigger_source: string;
    status: string;
    attempt_count: number;
    participants_fetched: number;
    matched_students: number;
    unknown_participants: number;
    started_at: string;
    completed_at: string | null;
  }>;
  webhook_events: Array<{
    id: string;
    event_key: string;
    provider: string;
    event_type: string;
    external_meeting_id: string | null;
    signature_verified: number;
    processing_status: string;
    received_at: string;
  }>;
}

export interface ClassCapabilities {
  role: string | null;
  can_view: boolean;
  can_view_roster: boolean;
  can_manage_class: boolean;
  can_manage_sessions: boolean;
  can_manage_roster: boolean;
  can_manage_staff: boolean;
  can_take_attendance: boolean;
  can_lock_attendance: boolean;
  can_confirm_teaching_log: boolean;
}

export type ClassOrigin = 'COHORT_LINKED' | 'STANDALONE';

export interface ClassSummary {
  id: string;
  code: string;
  title: string;
  subject: string;
  description: string;
  course: { id: string; code: string; title: string; status: CourseStatus } | null;
  cohort_id?: string | null;
  cohort?: { id: string; code: string; title: string; status?: string } | null;
  class_origin?: ClassOrigin;
  standalone_reason?: string | null;
  course_version_id?: string | null;
  course_version_number?: number | null;
  course_version?: { id: string; version_number: number; version_label: string; published_at?: string } | null;
  start_date: string | null;
  end_date: string | null;
  max_students: number | null;
  delivery_mode: DeliveryMode;
  status: ClassStatus;
  room: string;
  schedule_text: string;
  department_id: string | null;
  staff: StaffMember[];
  updated_at: string | null;
  student_count: number;
  sessions_total: number;
  sessions_done: number;
  sessions_unmarked: number;
  attendance_rate: number | null;
  next_session: { session_id: string; session_title: string; scheduled_start_at: string; scheduled_end_at: string; room_or_link: string } | null;
  capabilities?: ClassCapabilities;
}

export interface ClassDetail extends ClassSummary {
  capabilities: ClassCapabilities;
  upcoming_sessions: SessionSummary[];
  sessions_need_attendance: SessionSummary[];
  logs_unconfirmed: SessionSummary[];
  progress: { published_lessons: number; avg_completion_pct: number } | null;
}

export interface RosterStudent {
  id: string;
  code: string;
  full_name: string;
  email: string;
  enrollment_source?: 'ACADEMIC_ASSIGNED' | 'COHORT_SYNCED' | 'MAKEUP' | 'RETAKE' | 'SUPPLEMENTAL';
  status: 'ACTIVE' | 'DROPPED';
  enrolled_at: string;
  dropped_at: string | null;
  attendance: { present: number; late: number; excused: number; absent: number; rate: number | null };
  progress: { completed: number; total: number };
}

export interface EnrollResult {
  added: string[];
  reactivated: string[];
  already_enrolled: string[];
  not_found: string[];
}

export interface AttendanceRow {
  index: number;
  student_id: string;
  code: string;
  full_name: string;
  status: AttendanceStatus | null;
  note: string;
  check_in_at: string | null;
  check_in_method: 'MANUAL' | 'QR_CODE' | null;
  updated_at: string | null;
}

export interface AttendanceSheet {
  session: {
    id: string;
    title: string;
    start_at: string;
    end_at: string;
    room_or_link: string;
    session_status: string;
    cancel_reason: string;
    attendance_saved_at: string | null;
    attendance_locked_at: string | null;
  };
  class: { id: string; code: string; title: string; subject: string; delivery_mode: DeliveryMode; staff: Array<{ full_name: string; staff_role: string }> };
  counts: Record<AttendanceStatus | 'NOT_MARKED' | 'total', number>;
  items: AttendanceRow[];
  qr_active: boolean;
  capabilities: {
    can_edit: boolean;
    can_lock: boolean;
    can_unlock: boolean;
    can_use_qr: boolean;
    reason_required: boolean;
    not_open_reason: string | null;
  };
}

export interface AttendanceHistoryItem {
  id: string;
  previous_status: AttendanceStatus | null;
  new_status: AttendanceStatus;
  previous_note: string | null;
  new_note: string | null;
  change_reason: string;
  changed_by_name: string | null;
  changed_at: string;
  student_code: string;
  student_name: string;
}

export interface AttendanceStats {
  policy: AttendancePolicy;
  sessions_held: number;
  sessions_with_attendance: number;
  cancelled_sessions: number;
  class_totals: Record<AttendanceStatus | 'NOT_MARKED', number> & { rate: number | null };
  students: Array<{
    student_id: string;
    code: string;
    full_name: string;
    enrollment_status: string;
    total_sessions: number;
    present: number;
    late: number;
    excused: number;
    absent: number;
    not_marked: number;
    rate: number | null;
  }>;
  sessions: Array<{ id: string; title: string; start_at: string; attendance_saved: boolean } & Record<AttendanceStatus, number>>;
}

export interface QrState {
  active: boolean;
  code?: string;
  rotates_in_seconds?: number;
  rotation_interval_sec?: number;
  valid_until?: string;
  late_threshold_minutes?: number;
  checked_in_count?: number;
}

export interface DashboardCalendarSession {
  id: string;
  class_id: string;
  class_code: string;
  class_title: string;
  course_title: string;
  title: string;
  session_date: string;
  start_at: string;
  end_at: string;
  delivery_mode: string;
  room_or_link: string;
  session_status: string;
  confirmation_status: string;
  instructor_name: string;
}

export interface DashboardCourseStudentDist {
  class_id: string;
  class_code: string;
  class_title: string;
  course_id: string;
  course_code: string;
  course_title: string;
  subject: string;
  active_students: number;
  total_sessions: number;
  confirmed_sessions: number;
}

export interface Dashboard {
  counts: { courses: number; classes: number; students: number; sessions_today: number };
  today_sessions: SessionSummary[];
  upcoming_sessions: SessionSummary[];
  sessions_need_attendance: SessionSummary[];
  logs_unconfirmed: SessionSummary[];
  low_attendance: Array<{ class_id: string; class_code: string; student_id: string; full_name: string; code: string; rate: number }>;
  assignments_to_grade: number | null;
  leave_requests_pending?: number;
  attendance_policy: AttendancePolicy;
  delivery_mode_distribution?: Record<string, number>;
  course_student_distribution?: DashboardCourseStudentDist[];
  calendar_sessions?: DashboardCalendarSession[];
  teaching_hours_summary?: {
    period_month: string;
    total_sessions: number;
    confirmed_sessions: number;
    planned_periods: number;
    actual_hours: number;
  };
}

export interface LearnClass {
  id: string;
  code: string;
  title: string;
  subject: string;
  enrollment_source?: string;
  cohort?: { id: string; code: string; title: string } | null;
  course_version?: { id: string; version_number: number; version_label: string } | null;
  instructor_name: string;
  course: { id: string; title: string; status: CourseStatus; thumbnail_url: string } | null;
  progress: { completed: number; total: number; pct: number };
  resume_lesson_id: string | null;
  next_session: {
    session_id: string;
    session_title: string;
    scheduled_start_at: string;
    scheduled_end_at: string;
    room_or_link: string;
    delivery_mode?: DeliveryMode;
    live_status?: 'NOT_STARTED' | 'LIVE' | 'ENDED';
    virtual_room?: VirtualRoomSummary | null;
  } | null;
}

export interface LearnClassDetail {
  class: {
    id: string;
    code: string;
    title: string;
    room: string;
    schedule_text: string;
    instructor_name?: string;
    enrollment_source?: string;
    cohort?: { id: string; code: string; title: string } | null;
    course_version?: { id: string; version_number: number; version_label: string } | null;
  };
  course: { id: string; title: string; description: string; objectives: string; status: CourseStatus } | null;
  content_available: boolean;
  topics?: Array<{ id: string; code: string; title: string; description?: string; sort_order: number }>;
  chapters: Array<{ id: string; topic_id?: string | null; title: string; description: string; lessons: Array<{ id: string; title: string; duration_minutes: number; progress_status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' }> }>;
  upcoming_sessions?: Array<{
    id: string;
    title: string;
    teaching_content?: string;
    start_at: string;
    end_at: string;
    room_or_link: string;
    delivery_mode: DeliveryMode;
    live_status: 'NOT_STARTED' | 'LIVE' | 'ENDED';
    instructor_name: string;
    virtual_room: VirtualRoomSummary | null;
  }>;
  progress: { completed: number; total: number; pct: number };
}

export interface LearnLesson {
  id: string;
  title: string;
  description: string;
  objectives: string;
  duration_minutes: number;
  completion_rule: CompletionRule;
  min_video_watch_pct?: number;
  require_video_quizzes?: boolean;
  course_version?: { id: string; version_number: number; version_label: string } | null;
  chapter: { id: string; title: string };
  class_custom_note?: { instructor_note: string; custom_objectives: string } | null;
  blocks: LessonBlock[];
  video_markers?: StudentVideoMarker[];
  video_progress?: Record<string, VideoWatchProgress>;
  quiz_states?: Record<string, QuizBlockState>;
  resources: Record<string, Resource & { available: boolean }>;
  wiki_pages?: WikiPageItem[];
  linked_assets?: LessonLinkedAssetItem[];
  lesson_assignments?: LessonLinkedAssignmentItem[];
  lesson_exams?: LessonLinkedExamItem[];
  progress_status: 'IN_PROGRESS' | 'COMPLETED';
  position: { index: number; total: number };
  prev_lesson: { id: string; title: string } | null;
  next_lesson: { id: string; title: string } | null;
}


export type CurriculumStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
export type CohortStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
export type ExamScopeType = 'COURSE' | 'TOPIC' | 'CHAPTER' | 'LESSON';
export type ScoringPolicy = 'HIGHEST' | 'LATEST' | 'AVERAGE';
export type AssignmentSubmissionType = 'ONLINE_DIRECT' | 'TEXT' | 'FILE' | 'LINK' | 'MIXED';
export type LeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type LeaveReasonCategory = 'SICK' | 'FAMILY' | 'OFFICIAL_DUTY' | 'ACADEMIC_CONFLICT' | 'OTHER';
export type ForumCategory = 'QA' | 'DISCUSSION' | 'ANNOUNCEMENT' | 'EXPERIENCE';

export interface CurriculumItem {
  id: string;
  code: string;
  title: string;
  description: string;
  version: string;
  effective_date: string | null;
  department_id: string | null;
  status: CurriculumStatus;
  lifecycle_status?: 'DRAFT' | 'PENDING_APPROVAL' | 'PUBLISHED' | 'DEPRECATED';
  is_editable?: boolean;
  published_version_id?: string | null;
  draft_source_version_id?: string | null;
  program_type?: 'INSTRUCTOR_LED' | 'SELF_PACED';
  delivery_mode?: DeliveryMode;
  standard_duration_text?: string;
  final_tuition_fee?: number;
  service_fees_count?: number;
  service_fees_total?: number;
  subjects_count: number;
  cohorts_count: number;
  created_at: string;
  updated_at: string;
}

export interface CurriculumSubjectItem {
  id: string;
  course_id: string;
  course_code: string;
  course_title: string;
  subject_name: string;
  course_status: CourseStatus;
  course_version_id?: string | null;
  course_version_number?: number | null;
  course_version_label?: string | null;
  course_version_code?: string;
  instructor_id?: string | null;
  instructor_name: string;
  department_name?: string;
  latest_version_number: number | null;
  stage_id?: string | null;
  stage_code?: string | null;
  stage_title?: string | null;
  semester_order: number;
  sort_order: number;
  planned_periods: number;
  planned_hours: number;
  is_mandatory: boolean;
  note: string;
}

export interface CohortSummary {
  id: string;
  code: string;
  title: string;
  curriculum: { id: string; code: string; title: string; version: string; lifecycle_status?: LifecycleStatus } | null;
  curriculum_version_id?: string | null;
  curriculum_version_number?: number | null;
  curriculum_version_label?: string | null;
  version_pin_status?: 'PINNED' | 'BACKFILLED' | 'LEGACY_NEEDS_REVIEW';
  tuition_fee_snapshot?: number;
  pinned_version?: { id: string; version_number: number; version_label: string; status?: string; published_at?: string } | null;
  academic_year: string;
  semester: string;
  start_date: string | null;
  end_date: string | null;
  delivery_mode: DeliveryMode;
  location_note: string;
  coordinator_id: string | null;
  coordinator_name: string;
  max_students: number | null;
  department_id: string | null;
  status: CohortStatus;
  active_students_count: number;
  subject_classes_count: number;
  total_enrollments_count?: number;
  total_classes_count?: number;
  classes?: Array<{ id: string; code: string; course_id: string; course_title?: string }>;
  can_delete?: boolean;
  created_at: string;
  updated_at: string;
}

export interface CurriculumDetail extends CurriculumItem {
  stages?: CurriculumStageItem[];
  subjects: CurriculumSubjectItem[];
  cohorts: CohortSummary[];
  audit_logs: Array<{ id: string; action: string; actor_name: string; payload: Record<string, unknown>; created_at: string }>;
  capabilities: { can_manage: boolean; is_editable?: boolean };
}

export interface CohortStudentProgressRow {
  student_id: string;
  code: string;
  full_name: string;
  email: string;
  status: 'ACTIVE' | 'WITHDRAWN' | 'TRANSFERRED' | 'COMPLETED';
  enrolled_at: string;
  ended_at: string | null;
  note: string;
  attendance_rate: number | null;
  completed_lessons: number;
  total_lessons: number;
  completion_pct: number;
}

export interface CohortOutcomesData {
  scope_version_id: string | null;
  scope_version_label: string | null;
  source: 'PINNED_SNAPSHOT' | 'LEGACY_LIVE_FALLBACK';
  graduation_criteria?: {
    pass_all_mandatory: boolean;
    min_electives_passed: number;
    min_avg_score: number;
    min_attendance_pct: number;
    extra_requirements: string[];
    certificate_template_code: string;
  } | null;
  summary: PloCloCoverageData['summary'];
  plos: PloCloCoverageData['plo_report'];
  subjects: PloCloMatrixSubject[];
  mappings: PloCloMappingItem[];
  uncovered_plos: PloCloCoverageData['uncovered_plos'];
  course_report: PloCloCoverageData['course_report'];
}

export interface CohortDetail extends CohortSummary {
  pinned_curriculum_version?: {
    id: string;
    version_number: number;
    version_label: string;
    published_at: string;
    stages?: CurriculumStageItem[];
    service_fees?: CurriculumServiceFeeItem[];
    graduation_criteria?: CurriculumBlueprintData['curriculum']['graduation_criteria'];
    total_periods?: number | null;
    total_hours?: number | null;
    final_tuition_fee?: number;
  } | null;
  outcomes?: CohortOutcomesData | null;
  students: CohortStudentProgressRow[];
  curriculum_subjects: CurriculumSubjectItem[];
  subject_classes: Array<{
    id: string;
    code: string;
    title: string;
    subject: string;
    course_id: string;
    course_code: string;
    course_title: string;
    instructor_id?: string | null;
    instructor_name: string;
    delivery_mode: DeliveryMode;
    start_date: string | null;
    end_date: string | null;
    max_students?: number | null;
    room?: string;
    schedule_text?: string;
    status: ClassStatus;
    course_version_id: string | null;
    pinned_version_number: number | null;
    pinned_version_label: string;
    latest_version_number: number | null;
    has_newer_version: boolean;
    synced_students_count: number;
    extra_students_count: number;
    total_students_count: number;
  }>;
  instructors: Array<{ id: string; full_name: string; email: string; staff_role: string; class_codes: string[] }>;
  schedule: Array<{
    id: string;
    class_id: string;
    class_code: string;
    class_title: string;
    title: string;
    start_at: string;
    end_at: string;
    delivery_mode: DeliveryMode;
    session_status: string;
    room_or_link: string;
  }>;
  progress: CohortStudentProgressRow[];
  statistics: {
    distinct_active_students: number;
    distinct_synced_to_classes: number;
    distinct_extra_subject_students: number;
    subject_classes_count: number;
    avg_completion_pct: number;
    transferred_count: number;
    withdrawn_count: number;
    no_double_counting_note: string;
  };
  audit_logs: Array<{ id: string; action: string; actor_name: string; payload: Record<string, unknown>; created_at: string }>;
  capabilities: { can_manage: boolean };
}

export interface ContentTreeLesson {
  id: string;
  chapter_id: string;
  code: string;
  title: string;
  description: string;
  duration_minutes: number;
  sort_order: number;
  publish_status: LessonStatus;
  published_version: number;
  completion_rule: CompletionRule;
  questions_count: number;
  assignments_count: number;
  resources_count: number;
  wiki_count: number;
  exam_templates_count?: number;
}

export interface ContentTreeChapter {
  id: string;
  topic_id: string | null;
  code: string;
  title: string;
  description: string;
  status: LessonStatus;
  sort_order: number;
  lessons: ContentTreeLesson[];
  questions_count: number;
  assignments_count: number;
  resources_count: number;
  exam_templates_count?: number;
}

export interface ContentTreeTopic {
  id: string;
  course_id: string;
  code: string;
  title: string;
  description: string;
  sort_order: number;
  status: LessonStatus;
  chapters: ContentTreeChapter[];
  questions_count: number;
  assignments_count: number;
  resources_count: number;
  exam_templates_count?: number;
}

export interface CourseVersionSummary {
  id: string;
  version_number: number;
  version_label: string;
  status: string;
  changelog_note: string;
  published_by: string;
  published_by_name: string;
  published_at: string;
  topics_count: number;
  chapters_count: number;
  lessons_count: number;
  classes_using: Array<{ id: string; code: string; title: string; status: ClassStatus }>;
}

export interface WikiPageItem {
  id: string;
  course_id: string;
  topic_id: string | null;
  chapter_id: string | null;
  lesson_id: string | null;
  topic_title?: string;
  chapter_title?: string;
  lesson_title?: string;
  slug: string;
  title: string;
  summary: string;
  content_markdown: string;
  tags: string[];
  related_page_ids: string[];
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  updated_at: string;
}

export interface WikiPageDetail extends WikiPageItem {
  related_pages: Array<{ id: string; title: string; slug: string; summary: string }>;
  revisions: Array<{ id: string; revision_number: number; title: string; change_note: string; edited_by_name: string; created_at: string }>;
  can_edit: boolean;
}

export interface BankTreeCourse {
  id: string;
  code: string;
  title: string;
  subject: string;
  questions_count: number;
  official_questions_count?: number;
  draft_questions_count?: number;
  assignments_count: number;
  resources_count: number;
  paper_sets_count?: number;
  blueprints_count?: number;
  exam_templates_count?: number;
  can_edit: boolean;
  topics: ContentTreeTopic[];
}

export interface BankQuestionRow extends QuestionBankItem {
  asset_code?: string;
  course_code: string;
  course_title: string;
  topic_id: string | null;
  topic_title: string;
  chapter_id: string | null;
  chapter_title: string;
  lesson_id: string | null;
  lesson_title: string;
  bank_scope?: BankScope;
  asset_id?: string | null;
  workflow_status?: AssetWorkflowStatus;
  clo_id?: string | null;
  clo_code?: string;
  bloom_level?: BloomLevel | null;
  knowledge_mapping?: LiQuestionMappingSummary | null;
  current_version?: number;
  links_count?: number;
  usage_count?: number;
  response_count?: number;
  correct_count?: number;
  actual_difficulty?: number | null;
  last_calibrated_at?: string | null;
  created_at?: string;
}

export interface QuestionBankStats {
  total_count: number;
  mcq_count: number;
  essay_count: number;
  easy_count: number;
  medium_count: number;
  hard_count: number;
  very_hard_count: number;
  official_count: number;
  approved_count: number;
  review_count: number;
  draft_count: number;
}

export interface AssignmentBankItem {
  id: string;
  course_id: string;
  course_code?: string;
  course_title?: string;
  topic_id: string | null;
  topic_title?: string;
  chapter_id: string | null;
  chapter_title?: string;
  lesson_id: string | null;
  lesson_title?: string;
  title: string;
  description: string;
  instructions: string;
  submission_type: AssignmentSubmissionType;
  max_score: number;
  max_attempts: number;
  allow_resubmit: boolean;
  due_at?: string | null;
  relative_due_days?: number | null;
  is_mandatory?: boolean;
  tags: string[];
  rubric?: RubricItem[];
  attachments?: Array<Record<string, unknown>>;
  bank_scope?: BankScope;
  asset_id?: string | null;
  workflow_status?: AssetWorkflowStatus;
  current_version?: number;
  links_count?: number;
  outcomes?: Array<{ id: string; code: string; title: string; name: string; eval_method?: OutcomeEvalMethod | null }>;
  outcome_ids?: string[];
  updated_at: string;
}

export interface BankResourceItem {
  id: string;
  course_id: string;
  course_code: string;
  course_title: string;
  topic_id: string | null;
  topic_title: string;
  chapter_id: string | null;
  chapter_title: string;
  lesson_id: string | null;
  lesson_title: string;
  title: string;
  description: string;
  resource_type: 'LINK' | 'VIDEO' | 'PDF' | 'FILE';
  storage_provider: string;
  url: string | null;
  file_name: string | null;
  file_size_bytes?: number | null;
  visibility: 'ENROLLED' | 'INSTRUCTOR_ONLY';
  usage_type?: 'MANDATORY' | 'REFERENCE';
  tags?: string[];
  bank_scope?: BankScope;
  asset_id?: string | null;
  workflow_status?: AssetWorkflowStatus;
  current_version?: number;
  links_count?: number;
  outcomes?: Array<{ id: string; code: string; title: string; name: string; eval_method?: OutcomeEvalMethod | null }>;
  outcome_ids?: string[];
  updated_at: string;
}

export interface ClassExamItem {
  id: string;
  class_id: string;
  course_id: string;
  source_template_id?: string | null;
  paper_set_id?: string | null;
  paper_set_code?: string | null;
  legacy_table?: string | null;
  paper_set_title?: string | null;
  blueprint_id?: string | null;
  scope_type: ExamScopeType;
  topic_id: string | null;
  topic_title: string | null;
  chapter_id: string | null;
  chapter_title: string | null;
  lesson_id: string | null;
  lesson_title: string | null;
  title: string;
  description: string;
  time_limit_minutes: number;
  max_attempts: number;
  shuffle_questions: boolean;
  shuffle_options?: boolean;
  is_randomized_pool?: boolean;
  questions_per_attempt?: number | null;
  max_question_overlap?: number;
  scoring_policy: ScoringPolicy;
  pass_score_pct: number;
  open_at: string | null;
  close_at: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'CLOSED';
  outcomes?: Array<{ id: string; code: string; title: string; name: string; eval_method?: OutcomeEvalMethod | null }>;
  outcome_ids?: string[];
  question_count: number;
  total_points: number;
  attempt_count: number;
  submitted_count: number;
  pending_manual_count: number;
  updated_at: string;
}

export interface StudentExamItem extends ClassExamItem {
  class_code: string;
  class_title: string;
  course_title: string;
  attempts_used: number;
  in_progress_attempt_id: string | null;
  effective_score: number | null;
  effective_pct: number | null;
  passed: boolean | null;
  can_start: boolean;
  attempts: Array<{
    id: string;
    attempt_number: number;
    grading_status: 'IN_PROGRESS' | 'PENDING_MANUAL' | 'AUTO_GRADED' | 'GRADED';
    auto_score: number;
    manual_score: number;
    total_score: number;
    max_score: number;
    teacher_feedback: string;
    started_at: string;
    submitted_at: string | null;
    graded_at: string | null;
  }>;
}

export interface RubricItem {
  id: string;
  criterion: string;
  description?: string;
  max_points: number;
}

export interface RubricScoreItem {
  criterion_id: string;
  criterion: string;
  max_points: number;
  points: number;
  comment?: string;
}

export interface GradeAppealItem {
  id: string;
  target_type: 'ASSIGNMENT' | 'EXAM';
  target_id: string;
  target_title?: string;
  submission_or_attempt_id: string;
  subject_class_id: string;
  class_code?: string;
  class_title?: string;
  student_id: string;
  student_code?: string;
  student_name?: string;
  reason: string;
  current_score: number | null;
  requested_score: number | null;
  status: 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';
  reviewer_id: string | null;
  reviewer_name: string | null;
  final_score: number | null;
  resolution_note: string;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssignmentQuestionItem {
  id: string;
  question_id?: string | null;
  question_type: QuestionType;
  prompt: string;
  points: number;
  options: Array<{ id: string; text: string; media_url?: string | null; media_type?: QuestionMediaType }>;
  media_url?: string | null;
  media_type?: QuestionMediaType;
  media_items?: QuestionMediaItem[];
  blank_count?: number;
  ordering_items?: string[];
  matching_data?: {
    left_items: MatchingItemSpec[];
    right_items: MatchingItemSpec[];
  };
  group_title?: string;
  child_questions?: AssignmentQuestionItem[];
}

export interface AssignmentItemGrade {
  question_id: string;
  prompt: string;
  question_type: QuestionType;
  grading_status: 'GRADED' | 'PENDING_REVIEW';
  is_correct: boolean;
  earned_points: number;
  max_points: number;
  feedback: string;
  student_response?: Record<string, unknown>;
  correct_answer?: {
    correct_option_ids?: string[];
    accepted_texts?: string[];
    blanks?: FillBlankItemSpec[];
    sample_answer?: string;
    keywords?: string[];
    correct_sentence?: string;
    correct_pairs?: MatchingPairSpec[];
    children?: Record<string, unknown>;
  };
  explanation?: string;
}

export interface ClassAssignmentItem {
  id: string;
  class_id: string;
  course_id: string;
  assignment_bank_item_id: string | null;
  topic_id: string | null;
  topic_title: string | null;
  chapter_id: string | null;
  chapter_title: string | null;
  lesson_id: string | null;
  lesson_title: string | null;
  title: string;
  instructions: string;
  submission_type: AssignmentSubmissionType;
  max_score: number;
  max_attempts: number;
  allow_resubmit: boolean;
  open_at?: string | null;
  due_at: string | null;
  rubric?: RubricItem[];
  attachments: Array<Record<string, unknown> & { title?: string; url?: string }>;
  question_count?: number;
  status: 'DRAFT' | 'PUBLISHED' | 'CLOSED';
  students_touched: number;
  submissions_total: number;
  pending_grade_count: number;
  outcomes?: Array<{ id: string; code: string; title: string; name: string; eval_method?: OutcomeEvalMethod | null }>;
  outcome_ids?: string[];
  updated_at: string;
}

export interface AssignmentSubmissionRow {
  id: string;
  class_assignment_id: string;
  student_id: string;
  student_code?: string;
  student_name?: string;
  attempt_number: number;
  submission_text: string;
  submission_link: string;
  attachments: Array<{ title?: string; name?: string; url: string; file_name?: string; mime_type?: string; size_bytes?: number }>;
  rubric_scores?: RubricScoreItem[];
  answers?: Record<string, Record<string, unknown>>;
  item_grades?: AssignmentItemGrade[];
  auto_score?: number | null;
  status: 'DRAFT' | 'SUBMITTED' | 'GRADED' | 'RETURNED';
  score: number | null;
  teacher_feedback: string;
  submitted_at: string | null;
  graded_at: string | null;
  updated_at: string;
}

export interface StudentAssignmentItem extends ClassAssignmentItem {
  class_code: string;
  class_title: string;
  course_title: string;
  questions?: AssignmentQuestionItem[];
  latest_submission: AssignmentSubmissionRow | null;
  submissions: AssignmentSubmissionRow[];
  submitted_count: number;
  can_submit: boolean;
  is_overdue: boolean;
}

export interface LeaveRequestItem {
  id: string | number;
  class_id: string;
  class_code: string;
  class_title: string;
  session_id: string | null;
  session_title: string | null;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  student_id: string | null;
  student_code: string;
  student_name: string;
  reason_category: LeaveReasonCategory;
  reason: string;
  makeup_class_requested: string;
  evidence_url: string | null;
  evidence_name: string | null;
  status: LeaveRequestStatus;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_note: string;
  created_at: string | null;
  logs: Array<{ id: string; action: string; actor_name: string; note: string; created_at: string }>;
}

export interface ForumInfo {
  id: string;
  scope_type: 'COURSE' | 'CLASS';
  course_id: string | null;
  class_id: string | null;
  title: string;
  description: string;
}

export interface ForumThreadItem {
  id: string;
  forum_id: string;
  lesson_id: string | null;
  author_id: string;
  author_name: string;
  author_role: string;
  category: ForumCategory;
  title: string;
  body: string;
  is_pinned: boolean;
  is_locked: boolean;
  is_hidden: boolean;
  helpful_count: number;
  reply_count: number;
  helpful_by_me: boolean;
  last_activity_at: string;
  created_at: string;
}

export interface ForumReplyItem {
  id: string;
  thread_id: string;
  author_id: string;
  author_name: string;
  author_role: string;
  body: string;
  is_hidden: boolean;
  is_endorsed: boolean;
  helpful_count: number;
  helpful_by_me: boolean;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  notif_type: string;
  title: string;
  body: string;
  link_path: string | null;
  is_read: boolean;
  created_at: string;
}

export interface StudentOverviewData {
  total_classes: number;
  total_lessons: number;
  completed_lessons: number;
  overall_progress_pct: number;
  upcoming_sessions: Array<{
    session_id: string;
    class_id: string;
    class_code: string;
    class_title: string;
    session_title: string;
    scheduled_start_at: string;
    scheduled_end_at: string;
    delivery_mode: DeliveryMode;
    room_or_link: string;
  }>;
  pending_assignments: Array<{ id: string; class_id: string; class_code: string; class_title: string; title: string; due_at: string | null; max_score: number }>;
  pending_assignments_count: number;
  pending_exams: Array<{ id: string; class_id: string; class_code: string; class_title: string; title: string; time_limit_minutes: number; close_at: string | null }>;
  pending_exams_count: number;
  attendance_summary: { rate: number | null; present: number; late: number; excused: number; absent: number; total_sessions: number };
  pending_leave_requests: number;
  recent_grades: Array<{ id: string; class_id: string; class_code: string; class_title: string; source_type: string; title: string; score: number; max_score: number; updated_at: string }>;
  continue_learning: { class_id: string; class_code: string; class_title: string; lesson_id: string; lesson_title: string } | null;
  recent_forum_activity: Array<{ id: string; forum_id: string; title: string; author_name: string; reply_count: number; last_activity_at: string; forum_title: string }>;
  notifications: { unread_count: number; items: NotificationItem[] };
}

export interface ExamQuestionAttemptItem {
  id: string;
  question_id?: string | null;
  question_type: QuestionType;
  prompt: string;
  points: number;
  options: Array<{ id: string; text: string; is_correct?: boolean; media_url?: string | null; media_type?: QuestionMediaType }>;
  media_url?: string | null;
  media_type?: QuestionMediaType;
  media_items?: QuestionMediaItem[];
  blank_count?: number;
  ordering_items?: string[];
  matching_data?: {
    left_items: MatchingItemSpec[];
    right_items: MatchingItemSpec[];
  };
  group_title?: string;
  child_questions?: ExamQuestionAttemptItem[];
  response?: Record<string, unknown> | null;
  correct_answer?: {
    correct_option_ids?: string[];
    accepted_texts?: string[];
    blanks?: FillBlankItemSpec[];
    sample_answer?: string;
    keywords?: string[];
    correct_sentence?: string;
    correct_pairs?: MatchingPairSpec[];
    children?: Record<string, unknown>;
  };
  explanation?: string;
  grade?: {
    question_id: string;
    question_type?: QuestionType;
    grading_status: 'GRADED' | 'PENDING_REVIEW';
    is_correct: boolean;
    earned_points: number;
    max_points: number;
    feedback: string;
    normalized_response?: Record<string, unknown>;
  } | null;
}

export interface ExamAttemptDetail {
  id: string;
  exam_id?: string;
  class_id?: string;
  student_id?: string;
  student_code?: string;
  student_name?: string;
  attempt_number: number;
  grading_status: 'IN_PROGRESS' | 'PENDING_MANUAL' | 'AUTO_GRADED' | 'GRADED';
  auto_score: number;
  auto_max_score?: number;
  manual_score: number;
  manual_max_score?: number;
  total_score: number;
  max_score: number;
  pass_score_pct?: number;
  passed?: boolean | null;
  teacher_feedback: string;
  answers?: Record<string, unknown>;
  item_grades?: Record<string, { earned_points?: number; is_correct?: boolean; feedback?: string } | unknown>;
  started_at: string;
  submitted_at: string | null;
  graded_at?: string | null;
  remaining_seconds?: number;
  questions?: ExamQuestionAttemptItem[];
}

export type LifecycleStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'PUBLISHED' | 'DEPRECATED';
export type RoomType = 'THEORY_ROOM' | 'COMPUTER_LAB' | 'ONLINE';
export type AssessmentSourceType = 'ATTENDANCE' | 'ASSIGNMENT' | 'EXAM' | 'EXAM_MATRIX' | 'MANUAL';

export interface AssessmentComponentItem {
  id?: string;
  code: string;
  title: string;
  weight_pct: number;
  source_type: AssessmentSourceType;
  is_mandatory: boolean;
  outcomes?: Array<{ id: string; code: string; title: string; name: string; eval_method?: OutcomeEvalMethod | null }>;
  outcome_ids?: string[];
}

export interface SessionPlanItem {
  id: string;
  session_order: number;
  title: string;
  duration_minutes: number;
  periods_count: number;
  delivery_mode: DeliveryMode;
  required_room_type: RoomType;
  lesson_ids: string[];
  lessons: Array<{ id: string; title: string; duration_minutes: number; chapter_title: string }>;
  note: string;
}

export interface CourseTrainingProfile {
  course: {
    id: string;
    code: string;
    title: string;
    subject: string;
    department_id: string;
    department_name: string;
    instructor_id: string;
    instructor_name: string;
    description: string;
    objectives: string;
    outcomes: Array<{ id?: string; code: string; text: string }>;
    clos?: CourseCloItem[];
    department_relations?: CourseDepartmentRelationItem[];
    published_version_id?: string | null;
    draft_source_version_id?: string | null;
    reference_tuition_fee: number;
    theory_periods: number;
    practice_periods: number;
    self_study_periods: number;
    minutes_per_period: number;
    total_periods: number;
    total_hours: number;
    required_room_type: RoomType;
    required_room_types?: RoomType[];
    grading_scale: number;
    pass_score: number;
    exam_conditions: { min_attendance_pct: number; require_all_mandatory_assignments: boolean; min_assignment_pct?: number; extra_note?: string };
    lifecycle_status: LifecycleStatus;
    version_code: string;
  };
  prerequisites: Array<{ id: string; prerequisite_course_id: string; code: string; title: string; lifecycle_status: LifecycleStatus }>;
  candidate_courses: Array<{ id: string; code: string; title: string; subject: string; lifecycle_status: LifecycleStatus }>;
  assessment_components: AssessmentComponentItem[];
  weight_sum_pct: number;
  is_weight_valid: boolean;
  session_plan: SessionPlanItem[];
  lessons: Array<{ id: string; title: string; duration_minutes: number; chapter_title: string }>;
  versions: Array<{ id: string; version_number: number; version_label: string; status: string; changelog_note: string; published_by_name: string; published_at: string }>;
  capabilities: { can_manage: boolean; can_approve: boolean };
}

export interface CourseSyllabusData {
  course: { id: string; code: string; title: string };
  tree: Array<{
    id: string;
    code: string;
    title: string;
    chapters: Array<{
      id: string;
      code: string;
      title: string;
      lessons: Array<{
        id: string;
        code: string;
        title: string;
        duration_minutes: number;
        publish_status: LessonStatus;
        questions: Array<{ id: string; question_type: QuestionType; difficulty: string; prompt: string; points: number }>;
        assignments: Array<{ id: string; title: string; submission_type: string; max_score: number; due_at?: string | null; relative_due_days: number | null; is_mandatory: boolean }>;
        resources: Array<{ id: string; title: string; resource_type: string; url: string | null; file_name: string | null; usage_type: 'MANDATORY' | 'REFERENCE'; tags: string[] }>;
      }>;
    }>;
  }>;
}

export interface CourseVersionCompareData {
  available_versions: Array<{ id: string; version_number: number; version_label: string; published_at: string }>;
  diff: {
    lessons_added: Array<{ id: string; title: string; duration_minutes: number }>;
    lessons_removed: Array<{ id: string; title: string; duration_minutes: number }>;
    lessons_modified: Array<{ id: string; old_title: string; new_title: string; old_duration: number; new_duration: number; content_changed: boolean }>;
    duration_before: { theory: number; practice: number; self_study: number };
    duration_after: { theory: number; practice: number; self_study: number };
    tuition_before: number;
    tuition_after: number;
    assessment_before: AssessmentComponentItem[];
    assessment_after: AssessmentComponentItem[];
  } | null;
}

export interface CurriculumStageItem {
  id: string;
  code: string;
  title: string;
  stage_type: 'SEMESTER' | 'PHASE' | 'CUSTOM';
  sort_order: number;
  subjects_count: number;
  total_periods: number;
  total_hours: number;
}

export interface CurriculumStructureSubject {
  id: string;
  course_id: string;
  course_code: string;
  course_title: string;
  instructor_name?: string;
  course_department_name?: string;
  stage_id: string | null;
  semester_order: number;
  sort_order: number;
  planned_periods: number;
  effective_periods: number;
  effective_hours: number;
  theory_periods?: number;
  practice_periods?: number;
  self_study_periods?: number;
  minutes_per_period?: number;
  reference_tuition_fee: number;
  required_room_type: RoomType;
  is_mandatory: boolean;
  prerequisite_course_ids: string[];
  note: string;
}

export interface CurriculumServiceFeeItem {
  id?: string;
  code: string;
  title: string;
  amount: number;
  is_mandatory: boolean;
  note?: string;
}

export interface CurriculumStructureTotals {
  stages: CurriculumStageItem[];
  subjects: CurriculumStructureSubject[];
  service_fees: CurriculumServiceFeeItem[];
  prerequisite_warnings: Array<{
    type: 'MISSING_PREREQUISITE_IN_CURRICULUM' | 'PREREQUISITE_ORDER_VIOLATION';
    course_id: string;
    course_code: string;
    prerequisite_course_id: string;
    prerequisite_code: string;
    message: string;
  }>;
  totals: {
    subjects_count: number;
    mandatory_count: number;
    elective_count: number;
    total_periods: number;
    total_hours: number;
    subjects_tuition: number;
    services_tuition: number;
    auto_tuition_fee: number;
    final_tuition_fee: number;
    is_tuition_overridden: boolean;
  };
}

export interface CurriculumBlueprintData extends CurriculumStructureTotals {
  curriculum: {
    id: string;
    code: string;
    title: string;
    description: string;
    version: string;
    effective_date: string | null;
    status: CurriculumStatus;
    lifecycle_status: LifecycleStatus;
    is_editable?: boolean;
    published_version_id?: string | null;
    draft_source_version_id?: string | null;
    program_type: 'INSTRUCTOR_LED' | 'SELF_PACED';
    delivery_mode: DeliveryMode;
    standard_duration_months: number;
    standard_duration_text: string;
    target_audience: string;
    entry_requirements: string;
    auto_tuition_fee: number;
    final_tuition_fee: number;
    is_tuition_overridden: boolean;
    graduation_criteria: {
      pass_all_mandatory: boolean;
      min_electives_passed: number;
      min_avg_score: number;
      min_attendance_pct: number;
      require_mandatory_outcomes?: boolean;
      extra_requirements: string[];
      certificate_template_code: string;
    };
  };
  plos?: CurriculumPloItem[];
  outcomes_summary?: PloCloCoverageData['summary'];
  session_plans_by_course: Record<string, SessionPlanItem[]>;
  certificate_templates: Array<{ id: string; code: string; title: string; issuer_name: string }>;
  candidate_courses: Array<{ id: string; code: string; title: string; reference_tuition_fee: number; theory_periods: number; practice_periods: number; lifecycle_status: LifecycleStatus }>;
  versions: Array<{ id: string; version_number: number; version_label: string; status?: string; changelog_note: string; published_by_name: string; published_at: string }>;
  audit_logs: Array<{ id: string; action_type: string; actor_name: string; payload: Record<string, unknown>; created_at: string }>;
  capabilities: { can_manage: boolean; can_approve?: boolean; is_editable?: boolean };
}

export interface CurriculumVersionCompareData {
  available_versions: Array<{ id: string; version_number: number; version_label: string; published_at: string }>;
  diff: {
    subjects_added: Array<{ course_id: string; code: string; title: string; periods: number }>;
    subjects_removed: Array<{ course_id: string; code: string; title: string; periods: number }>;
    subjects_changed: Array<{ course_id: string; code: string; title: string; old_periods: number; new_periods: number }>;
    periods_before: number;
    periods_after: number;
    tuition_before: number;
    tuition_after: number;
    graduation_changed: boolean;
  } | null;
}

export interface CampusItem {
  id: string;
  code: string;
  name: string;
  address: string;
  open_time: string;
  close_time: string;
  travel_buffers: Record<string, number>;
  classrooms_count?: number;
}

export interface ClassroomItem {
  id: string;
  campus_id: string;
  campus_code?: string;
  campus_name?: string;
  code: string;
  name: string;
  floor?: string;
  room_type: RoomType;
  capacity: number;
  equipment_note: string;
  scheduled_sessions_count?: number;
}

export interface ShiftPresetItem {
  id: string;
  code: string;
  title: string;
  start_time: string;
  end_time: string;
  periods_count: number;
  sort_order?: number;
  scheduled_sessions_count?: number;
}

export interface AcademicHolidayItem {
  id: string;
  campus_id: string | null;
  title: string;
  start_date: string;
  end_date: string;
  is_recurring_yearly: number | boolean;
  note: string;
}

export interface InstructorAvailabilityItem {
  id: string;
  instructor_id: string;
  instructor_name?: string;
  instructor_code?: string;
  rule_type: 'WEEKLY' | 'DATE';
  weekday: number | null;
  specific_date: string | null;
  start_time: string;
  end_time: string;
  status: 'BUSY' | 'AVAILABLE';
  note: string;
}

export interface FacilitiesOverview {
  campuses: CampusItem[];
  classrooms: ClassroomItem[];
  shifts: ShiftPresetItem[];
  holidays: AcademicHolidayItem[];
  instructors: Array<{ id: string; code: string; full_name: string; email: string; department_id: string | null }>;
  availabilities: InstructorAvailabilityItem[];
  capabilities: { can_manage_facilities: boolean };
}

export interface TimetableSessionItem {
  id: string;
  class_id: string;
  class_code: string;
  class_title: string;
  cohort_id: string | null;
  course_id: string | null;
  title: string;
  start_at: string;
  end_at: string;
  date: string;
  shift_code?: string | null;
  start_time: string;
  end_time: string;
  schedule_state: 'UNSCHEDULED' | 'DRAFT' | 'PUBLISHED';
  session_status: string;
  session_kind: 'REGULAR' | 'MAKEUP';
  planned_periods: number;
  campus_id: string | null;
  campus_code: string;
  campus_name: string;
  classroom_id: string | null;
  classroom_code: string;
  classroom_name: string;
  classroom_capacity: number | null;
  instructor_id: string | null;
  instructor_name: string;
  is_substitute: boolean;
  merged_group_code: string | null;
  delivery_mode: DeliveryMode;
}

export interface UnscheduledSessionItem {
  id: string;
  class_id: string;
  class_code: string;
  class_title: string;
  title: string;
  planned_periods: number;
  required_room_type: RoomType;
  instructor_id: string | null;
  instructor_name: string;
}

export interface TimetableGridData {
  from: string;
  to: string;
  items: TimetableSessionItem[];
  unscheduled_items: UnscheduledSessionItem[];
}

export interface TimetableSlotHint {
  date: string;
  shift_code: string;
  shift_title: string;
  start_time: string;
  end_time: string;
  valid: boolean;
  conflicts: Array<{ code: string; message: string }>;
}

export interface TimetableAuditReport {
  checked_classes: number;
  total_conflicts: number;
  all_hours_sufficient?: boolean;
  classes: Array<{
    class_id: string;
    class_code: string;
    class_title: string;
    planned_periods: number;
    target_periods?: number;
    scheduled_periods: number;
    unscheduled_sessions: number;
    unscheduled_sessions_count?: number;
    is_hours_sufficient: boolean;
    conflicts_count: number;
    conflicts: Array<{ session_id: string; session_title: string; date: string; time?: string; code: string; message: string }>;
  }>;
}

export interface InstructorQuotaRow {
  instructor_id: string;
  instructor_code: string;
  instructor_name: string;
  email: string;
  department_id: string | null;
  department_name: string;
  period_key: string;
  standard_periods: number;
  standard_hours: number;
  note: string;
}

export interface TeachingHoursAnalytics {
  period_month: string;
  from: string;
  to: string;
  totals: {
    total_sessions: number;
    confirmed_sessions: number;
    substitute_sessions: number;
    makeup_sessions: number;
    cancelled_sessions: number;
    theory_periods: number;
    practice_periods: number;
    online_periods: number;
    total_periods: number;
    total_hours: number;
    overtime_hours: number;
  };
  by_instructor: Array<{
    instructor_id: string;
    instructor_name: string;
    department_id: string | null;
    total_sessions: number;
    confirmed_sessions: number;
    regular_sessions: number;
    substitute_sessions: number;
    substituted_out_sessions: number;
    makeup_sessions: number;
    cancelled_sessions: number;
    theory_periods: number;
    practice_periods: number;
    online_periods: number;
    total_periods: number;
    total_hours: number;
    quota_periods: number;
    quota_hours: number;
    overtime_periods: number;
    overtime_hours: number;
  }>;
  by_course: Array<{
    course_id: string | null;
    course_code: string;
    course_title: string;
    sessions_count: number;
    theory_periods: number;
    practice_periods: number;
    online_periods: number;
    total_periods: number;
    total_hours: number;
  }>;
  by_class: Array<{
    class_id: string;
    class_code: string;
    class_title: string;
    course_code: string;
    sessions_count: number;
    substitute_sessions: number;
    makeup_sessions: number;
    total_periods: number;
    total_hours: number;
  }>;
  sessions: Array<{
    session_id: string;
    class_id: string;
    class_code: string;
    class_title: string;
    course_code: string;
    course_title: string;
    session_title: string;
    scheduled_start_at: string;
    scheduled_end_at: string;
    actual_start_at: string;
    actual_end_at: string;
    scheduled_instructor_id: string;
    scheduled_instructor_name: string;
    actual_instructor_id: string;
    actual_instructor_name: string;
    is_substitute: boolean;
    substitute_reason: string;
    session_kind: 'REGULAR' | 'MAKEUP';
    session_status: string;
    confirmation_status: string;
    hour_category: 'THEORY' | 'PRACTICE' | 'ONLINE';
    periods: number;
    hours: number;
    timesheet_locked_id: string | null;
  }>;
}

export interface TeachingTimesheetItem {
  id: string;
  period_month: string;
  instructor_id: string;
  instructor_name: string;
  department_id: string | null;
  total_sessions: number;
  regular_sessions: number;
  substitute_sessions: number;
  makeup_sessions: number;
  cancelled_sessions: number;
  theory_periods: number;
  practice_periods: number;
  online_periods: number;
  total_periods: number;
  total_hours: number;
  quota_hours: number;
  overtime_hours: number;
  status: 'DRAFT' | 'PENDING_TEACHER' | 'DISPUTED' | 'TEACHER_CONFIRMED' | 'APPROVED' | 'LOCKED';
  teacher_note: string | null;
  review_note: string | null;
  teacher_confirmed_at: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  locked_by_name: string | null;
  locked_at: string | null;
  finance_batch_code: string | null;
  updated_at: string;
}

export interface TeachingTimesheetLineItem {
  id: string;
  timesheet_id: string;
  session_id: string;
  subject_class_id: string;
  class_code: string;
  course_code: string;
  course_title: string;
  session_title: string;
  session_date: string;
  start_at: string;
  end_at: string;
  hour_category: 'THEORY' | 'PRACTICE' | 'ONLINE';
  role_kind: 'PRIMARY' | 'SUBSTITUTE' | 'MAKEUP';
  periods: number;
  hours: number;
}

// Phase 2 — Tổ chức đa đơn vị, Chủ quản môn học, CLO / PLO & Ma trận PLO–CLO
export interface DepartmentMembershipItem {
  id: string;
  user_id: string;
  user_code?: string;
  email?: string;
  full_name?: string;
  roles?: string[];
  department_id: string;
  department_code?: string;
  department_name?: string;
  org_type?: 'ORGANIZATION' | 'FACULTY' | 'DEPARTMENT' | 'CENTER';
  membership_type: 'PRIMARY' | 'CONCURRENT';
  position_title: string;
  position_code: string | null;
  effective_from: string | null;
  effective_to: string | null;
  is_active?: number | boolean;
}

export interface CourseDepartmentRelationItem {
  id: string;
  course_id: string;
  department_id: string;
  department_code?: string;
  department_name?: string;
  org_type?: string;
  relation_type: 'OWNER' | 'CO_TEACHING' | 'CONSUMER';
  effective_from: string | null;
  effective_to: string | null;
  note: string;
}

export interface CourseOwnershipTransferItem {
  id: string;
  course_id: string;
  from_department_id: string | null;
  from_department_name?: string | null;
  to_department_id: string;
  to_department_name: string;
  effective_date: string;
  keep_previous_as_co_teaching: number | boolean;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED';
  requested_by_name?: string | null;
  approved_by_name?: string | null;
  approved_at?: string | null;
  created_at: string;
}

export interface CourseOwnershipData {
  course_id: string;
  owner_department_id: string | null;
  owner_department_name: string;
  owner: CourseDepartmentRelationItem | null;
  relations: CourseDepartmentRelationItem[];
  transfers: CourseOwnershipTransferItem[];
  capabilities: {
    can_manage_collaborators: boolean;
    can_transfer_ownership: boolean;
    can_decide_transfer: boolean;
  };
}

export type BloomLevel = 'REMEMBER' | 'UNDERSTAND' | 'APPLY' | 'ANALYZE' | 'EVALUATE' | 'CREATE';

export interface CourseCloItem {
  id: string;
  course_id: string;
  course_version_id: string | null;
  source_clo_id?: string | null;
  code: string;
  title: string;
  description: string;
  bloom_level: BloomLevel | null;
  assessment_level: string;
  evidence: string;
  sort_order: number;
}

export interface CurriculumPloItem {
  id: string;
  curriculum_id: string;
  curriculum_version_id: string | null;
  source_plo_id?: string | null;
  code: string;
  title: string;
  description: string;
  assessment_level: string;
  evidence: string;
  sort_order: number;
}

export type PloMappingLevel = 'I' | 'R' | 'M';

export interface PloCloMappingItem {
  id?: string;
  curriculum_id?: string;
  curriculum_version_id?: string | null;
  plo_id: string;
  course_id: string;
  course_version_id: string | null;
  clo_id: string;
  mapping_level: PloMappingLevel;
  contribution_weight: number | null;
  evidence: string;
  assessment_method: string;
}

export interface PloCloMatrixSubject {
  course_id: string;
  course_code: string;
  course_title: string;
  course_version_id: string | null;
  course_version_number: number | null;
  course_version_label: string | null;
  clos: CourseCloItem[];
}

export interface PloCloMatrixData {
  curriculum: {
    id: string;
    code: string;
    title: string;
    lifecycle_status: LifecycleStatus;
    version: string;
  };
  scope_version_id: string | null;
  version: { id: string; version_number: number; version_label: string; published_at: string } | null;
  is_editable: boolean;
  plos: CurriculumPloItem[];
  subjects: PloCloMatrixSubject[];
  mappings: PloCloMappingItem[];
  versions: Array<{ id: string; version_number: number; version_label: string; status: string; published_at: string }>;
}

export interface PloCloCoverageData {
  curriculum_id: string;
  scope_version_id: string | null;
  versions: Array<{ id: string; version_number: number; version_label: string; status: string; published_at: string }>;
  summary: {
    total_plos: number;
    covered_plos: number;
    uncovered_plos: number;
    mastered_plos: number;
    coverage_pct: number;
    total_clos: number;
    mapped_clos: number;
    unlinked_clos: number;
    total_mappings: number;
    level_counts: { I: number; R: number; M: number };
  };
  plo_report: Array<{
    plo_id: string;
    code: string;
    title: string;
    description: string;
    assessment_level: string;
    evidence: string;
    is_covered: boolean;
    has_mastered: boolean;
    mapped_clos_count: number;
    courses_count: number;
    level_counts: { I: number; R: number; M: number };
    total_contribution_weight: number;
    mappings: Array<{
      id: string;
      clo_id: string;
      clo_code: string;
      clo_description: string;
      course_id: string;
      course_code: string;
      course_title: string;
      course_version_id: string | null;
      mapping_level: PloMappingLevel;
      contribution_weight: number | null;
      evidence: string;
      assessment_method: string;
    }>;
  }>;
  uncovered_plos: Array<{ plo_id: string; code: string; title: string; description: string }>;
  plos_without_mastered: Array<{ plo_id: string; code: string; title: string }>;
  course_report: Array<{
    course_id: string;
    course_code: string;
    course_title: string;
    course_version_id: string | null;
    course_version_label: string | null;
    total_clos: number;
    mapped_clos: number;
    unlinked_clos: number;
    mappings_count: number;
    unlinked_clo_items: Array<{ id: string; code: string; description: string }>;
  }>;
  unlinked_clos: Array<{ id: string; code: string; description: string; course_id: string; course_code: string; course_title: string }>;
}

// Phase 3 — Asset Core độc lập, Tách Teaching Bank / Exam Bank, Liên kết N:N & Workflow Engine
export type BankScope = 'TEACHING_BANK' | 'EXAM_BANK';
export type AssetKind =
  | 'RESOURCE'
  | 'VIDEO'
  | 'PDF'
  | 'FILE'
  | 'LINK'
  | 'PRACTICE_QUESTION'
  | 'EXAM_QUESTION'
  | 'ASSIGNMENT'
  | 'QUIZ'
  | 'EXAM_MATRIX'
  | 'EXAM_PAPER_SET';
export type AssetWorkflowStatus = 'DRAFT' | 'REVIEW' | 'APPROVED' | 'OFFICIAL' | 'REJECTED' | 'ARCHIVED';
export type ShareMode = 'LINK_USE' | 'INDEPENDENT_COPY' | 'CO_AUTHOR';
export type AssetPermissionRole = 'OWNER' | 'CO_AUTHOR' | 'CONTRIBUTOR' | 'CONSUMER' | 'APPROVER';
export type ResourceRole = 'PRIMARY' | 'LEARNING_MATERIAL' | 'REFERENCE' | 'PRACTICE' | 'ASSIGNMENT' | 'ASSESSMENT';

export interface WorkflowLevelDef {
  level: number;
  label: string;
  roles: string[];
}

export interface WorkflowConfigItem {
  id: string;
  code: string;
  name: string;
  bank_scope: BankScope;
  asset_kind: string;
  department_id: string | null;
  required_levels: number;
  level_roles: WorkflowLevelDef[];
  require_official_release: boolean;
  enforce_official_for_exam: boolean;
  allow_self_approve: boolean;
  is_active: number | boolean;
  updated_at: string;
}

export interface AssetCapabilities {
  explicit_roles: AssetPermissionRole[];
  can_view: boolean;
  can_edit: boolean;
  can_create_version: boolean;
  can_link: boolean;
  can_copy: boolean;
  can_manage_permissions: boolean;
  can_delete: boolean;
  can_submit_review: boolean;
  can_approve_step: boolean;
  can_return_revision: boolean;
  can_publish_official: boolean;
  next_approval_level: number | null;
  next_approval_label: string | null;
}

export interface ResourceAssetItem {
  id: string;
  asset_code: string;
  bank_scope: BankScope;
  asset_kind: AssetKind;
  course_id: string | null;
  course_code?: string;
  course_title?: string;
  department_id: string | null;
  owner_user_id: string | null;
  owner_name?: string;
  legacy_table: string | null;
  legacy_id: string | null;
  source_asset_id: string | null;
  title: string;
  description: string;
  clo_id: string | null;
  clo_code?: string;
  bloom_level: BloomLevel | null;
  difficulty: QuestionDifficulty | null;
  tags: string[];
  current_version_number: number;
  latest_version_id: string | null;
  official_version_id: string | null;
  workflow_status: AssetWorkflowStatus;
  current_approval_level: number;
  required_approval_levels: number;
  links_count: number;
  capabilities: AssetCapabilities;
  updated_at: string;
}

export interface ResourceAssetVersion {
  id: string;
  asset_id: string;
  version_number: number;
  version_label: string;
  content_snapshot: Record<string, unknown>;
  change_note: string;
  workflow_status: AssetWorkflowStatus;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
}

export interface LessonResourceLinkItem {
  id: string;
  asset_id: string;
  asset_version_id: string | null;
  version_label?: string | null;
  course_id: string;
  course_code: string;
  course_title: string;
  chapter_title?: string | null;
  lesson_id: string;
  lesson_title: string;
  share_mode: ShareMode;
  resource_role: ResourceRole;
  usage_type: 'MANDATORY' | 'REFERENCE';
  sort_order: number;
  linked_by: string | null;
  linked_by_name: string | null;
  linked_at: string;
}

export interface AssetPermissionItem {
  id: string;
  asset_id: string;
  subject_type: 'USER' | 'DEPARTMENT';
  subject_id: string;
  subject_name?: string;
  subject_code?: string;
  permission_role: AssetPermissionRole;
  share_mode: ShareMode;
  granted_by: string | null;
  created_at: string;
}

export interface AssetWorkflowLogItem {
  id: string;
  asset_id: string;
  asset_version_number: number;
  from_status: string;
  to_status: string;
  action: string;
  approval_level: number;
  comment: string;
  actor_id: string;
  actor_name: string;
  actor_roles: string[];
  created_at: string;
}

export interface ResourceAssetDetail extends ResourceAssetItem {
  course: { id: string; code: string; title: string; department_id: string | null } | null;
  clo: { id: string; code: string; title: string; description: string } | null;
  workflow_config: WorkflowConfigItem;
  versions: ResourceAssetVersion[];
  lesson_links: LessonResourceLinkItem[];
  permissions: AssetPermissionItem[];
  workflow_logs: AssetWorkflowLogItem[];
  content: Record<string, unknown> | null;
}

export type QuestionFormatGroup = 'OBJECTIVE' | 'ESSAY';

export type InventoryDifficultyGrid = Record<QuestionDifficulty, { OBJECTIVE: number; ESSAY: number; TOTAL: number }>;

export interface ChapterSliceItem {
  slice_key: string;
  question_type: QuestionType;
  type_label: string;
  question_format: QuestionFormatGroup;
  difficulty: QuestionDifficulty;
  difficulty_label: string;
  default_score: number;
  available_count: number;
  question_ids: string[];
  unit_label?: string;
}

export interface AvailableChapterSlice {
  chapter_id: string;
  chapter_code?: string;
  chapter_name: string;
  topic_id: string | null;
  topic_title?: string;
  total_questions: number;
  slices: ChapterSliceItem[];
}

export interface WizardSliceConfig extends ChapterSliceItem {
  selected_count: number;
}

export interface WizardChapterConfig {
  id: string;
  chapter_id: string;
  chapter_name: string;
  topic_id?: string | null;
  slices: WizardSliceConfig[];
}

export interface WizardSectionConfig {
  id: string;
  name: string;
  target_points: number;
  auto_distribute_mcq: boolean;
  chapters: WizardChapterConfig[];
}

export interface ExamBankInventory {
  course_id: string;
  course_code: string;
  course_title: string;
  total_all: number;
  total_official: number;
  total_unofficial?: number;
  official_grid: InventoryDifficultyGrid;
  all_grid: InventoryDifficultyGrid;
  chapter_slices?: AvailableChapterSlice[];
  topics: Array<{
    id: string;
    code: string;
    title: string;
    total_official: number;
    official_grid: InventoryDifficultyGrid;
    chapters: Array<{
      id: string;
      code: string;
      title: string;
      total_official: number;
      official_grid: InventoryDifficultyGrid;
    }>;
  }>;
  clos: Array<{
    id: string;
    code: string;
    title: string;
    total_official: number;
    official_grid: InventoryDifficultyGrid;
  }>;
}

export interface Matrix2DRowConfig {
  id: string;
  label: string;
  topic_id?: string | null;
  chapter_id?: string | null;
  clo_id?: string | null;
  cells: Record<QuestionDifficulty, { OBJECTIVE: number; ESSAY: number }>;
}

export interface ExamMatrix2DConfig {
  mode?: 'GRID_2D' | 'SECTIONS_SLICES';
  row_mode?: 'TOPIC_CHAPTER' | 'CLO';
  scale_points?: number;
  matrix_type?: 'mixed' | 'mcq' | 'essay';
  material_policy?: string;
  notes?: string;
  auto_distribute_mcq?: boolean;
  sections?: WizardSectionConfig[];
  ratios?: Record<QuestionDifficulty, number>;
  points_per_cell?: Record<QuestionDifficulty, { OBJECTIVE: number; ESSAY: number }>;
  rows?: Matrix2DRowConfig[];
}

export interface ExamBlueprintValidationResult {
  is_valid: boolean;
  total_questions: number;
  total_points: number;
  scale_points: number;
  enforced_official_only: boolean;
  distribution_by_difficulty: Record<QuestionDifficulty, { count: number; points: number }>;
  distribution_by_format: Record<QuestionFormatGroup, { count: number; points: number }>;
  cell_shortages: Array<{
    rule_index: number;
    row_label?: string;
    required: number;
    available_official: number;
    difficulty?: QuestionDifficulty | null;
    question_format?: QuestionFormatGroup | null;
  }>;
  errors: string[];
  warnings: string[];
}

export interface ExamBlueprintRule {
  clo_id: string | null;
  clo_code?: string;
  topic_id?: string | null;
  topic_title?: string;
  chapter_id?: string | null;
  chapter_title?: string;
  row_label?: string;
  bloom_level: BloomLevel | null;
  difficulty: QuestionDifficulty | null;
  question_format?: QuestionFormatGroup | null;
  question_count: number;
  points_per_question: number;
}

export interface ExamBlueprintItem {
  id: string;
  asset_id: string | null;
  course_id: string;
  course_code?: string;
  course_title?: string;
  code: string;
  title: string;
  description: string;
  duration_minutes: number;
  total_questions: number;
  total_points: number;
  rules: ExamBlueprintRule[];
  matrix_config?: ExamMatrix2DConfig;
  workflow_status: AssetWorkflowStatus;
  current_approval_level?: number;
  required_approval_levels?: number;
  created_at: string;
  updated_at: string;
}

export interface ExamBlueprintPreview {
  blueprint_id: string;
  title: string;
  enforced_official_only: boolean;
  total_selected: number;
  total_points: number;
  questions: Array<{
    id: string;
    prompt: string;
    question_type: QuestionType;
    difficulty: QuestionDifficulty;
    bloom_level: BloomLevel | null;
    clo_id: string | null;
    workflow_status: AssetWorkflowStatus;
    points: number;
  }>;
}

export interface ExamPaperSetItem {
  id: string;
  asset_id: string | null;
  course_id: string;
  course_code?: string;
  course_title?: string;
  bank_scope: BankScope;
  blueprint_id: string | null;
  code: string;
  title: string;
  description: string;
  duration_minutes: number;
  pass_score_pct: number;
  shuffle_questions: boolean;
  total_questions: number;
  total_points: number;
  variants_count?: number;
  workflow_status: AssetWorkflowStatus;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExamPaperVariantItem {
  id: string;
  paper_set_id: string;
  variant_code: string;
  seed: string;
  question_order: string[];
  option_shuffles: Record<string, string[]>;
  total_questions: number;
  total_points: number;
  created_at: string;
}

export interface ExamPaperVariantDetail {
  id: string;
  paper_set_id: string;
  paper_set_code: string;
  paper_set_title: string;
  course_code: string;
  course_title: string;
  duration_minutes: number;
  variant_code: string;
  total_questions: number;
  total_points: number;
  option_shuffles: Record<string, string[]>;
  questions: Array<{
    order_no: number;
    bank_question_id: string;
    question_type: QuestionType;
    difficulty: QuestionDifficulty;
    points: number;
    prompt: string;
    options: Array<{ id: string; label: string; text: string; is_correct: boolean }>;
    correct_labels: string[];
    explanation: string;
  }>;
}

export interface PaperSetOverlapSimulation {
  paper_set_id: string;
  pool_size: number;
  questions_per_instance: number;
  student_count: number;
  max_question_overlap: number;
  max_overlap_observed: number;
  average_overlap_observed: number;
  within_threshold_pairs: number;
  total_pairs: number;
  feasible_rate_pct: number;
  display_count: number;
  pairwise_matrix: number[][];
}

export interface DuplicateQuestionScanResult {
  has_duplicates: boolean;
  threshold_pct: number;
  total_scanned: number;
  recommendation: string;
  matches: Array<{
    matched_question_id: string;
    asset_id: string | null;
    asset_code: string;
    course_id: string;
    course_code: string;
    course_title: string;
    bank_scope: BankScope;
    question_type: QuestionType;
    difficulty: QuestionDifficulty;
    workflow_status: AssetWorkflowStatus;
    matched_prompt: string;
    similarity_pct: number;
    verdict: string;
  }>;
}

export interface ExamPaperSetDetail extends ExamPaperSetItem {
  questions: Array<{
    id: string;
    paper_set_id: string;
    bank_question_id: string;
    prompt: string;
    question_type: QuestionType;
    difficulty: QuestionDifficulty;
    clo_id: string | null;
    workflow_status: AssetWorkflowStatus;
    points: number;
    sort_order: number;
    spec?: QuestionSpec;
  }>;
}

export interface CourseExamTemplateItem {
  id: string;
  course_id: string;
  course_code?: string;
  course_title?: string;
  bank_scope?: BankScope;
  scope_type: ExamScopeType;
  topic_id: string | null;
  topic_title?: string | null;
  chapter_id: string | null;
  chapter_title?: string | null;
  lesson_id: string | null;
  lesson_title?: string | null;
  paper_set_id: string | null;
  paper_set_code?: string | null;
  paper_set_title?: string | null;
  paper_set_status?: AssetWorkflowStatus | null;
  blueprint_id: string | null;
  blueprint_code?: string | null;
  blueprint_title?: string | null;
  blueprint_status?: AssetWorkflowStatus | null;
  question_ids: string[];
  title: string;
  description: string;
  time_limit_minutes: number;
  max_attempts: number;
  shuffle_questions: boolean;
  shuffle_options?: boolean;
  is_randomized_pool?: boolean;
  questions_per_attempt?: number | null;
  max_question_overlap?: number;
  scoring_policy: ScoringPolicy;
  pass_score_pct: number;
  is_mandatory: boolean;
  sort_order: number;
  status: 'ACTIVE' | 'ARCHIVED';
  outcomes?: Array<{ id: string; code: string; title: string; name: string; eval_method?: OutcomeEvalMethod | null }>;
  outcome_ids?: string[];
  created_at: string;
  updated_at: string;
  can_edit?: boolean;
}

// =========================================================================
// CHUẨN ĐẦU RA ĐÀO TẠO NGẮN HẠN (Không sử dụng thuật ngữ PLO/CLO trên UI)
// =========================================================================

export type OutcomeEvalMethod = 'SCORE' | 'INSTRUCTOR';
export type OutcomeAggRule = 'ALL' | 'ANY';
export type OutcomeResultStatus = 'NOT_EVALUATED' | 'INSUFFICIENT_DATA' | 'PASSED' | 'FAILED';
export type OutcomeSourceType = 'QUESTION' | 'ASSIGNMENT' | 'EXAM' | 'COMPONENT' | 'CLASS_ASSIGNMENT' | 'CLASS_EXAM';

export interface OutcomeGroupItem {
  id: string;
  code: string;
  name: string;
  description: string;
  sort_order: number;
  is_active: boolean;
  department_id?: string | null;
}

export interface AssessmentSourceLinkItem {
  id?: string;
  source_type: OutcomeSourceType;
  source_id: string;
  type_label?: string;
  title?: string;
  max_points?: number | null;
  meta?: string;
  missing_target?: boolean;
}

export interface CourseOutcomeItem {
  id: string;
  course_id: string;
  course_version_id?: string | null;
  source_clo_id?: string | null;
  code: string;
  title: string;
  name: string;
  description: string;
  full_description?: string;
  group_id: string | null;
  group_name: string | null;
  eval_method: OutcomeEvalMethod | null;
  pass_threshold_pct: number | null;
  is_required: boolean | null;
  status: 'ACTIVE' | 'INACTIVE';
  sort_order: number;
  is_legacy_unconfigured: boolean;
  assessment_links: AssessmentSourceLinkItem[];
  assessment_links_count: number;
  config_warnings?: string[];
  linked_programs_count?: number;
  linked_curricula?: Array<{ id: string; code: string; title: string; program_outcome_id: string; program_outcome_code: string; program_outcome_title: string }>;
  used_in_cohorts?: Array<{ cohort_id: string; cohort_code: string; cohort_title: string; cohort_status: string }>;
  evaluation_results_count?: number;
  can_hard_delete?: boolean;
  delete_block_reason?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CourseOutcomesData {
  course: {
    id: string;
    code: string;
    title: string;
    lifecycle_status: LifecycleStatus;
    version_code: string;
    published_version_id: string | null;
  };
  scope_version_id: string | null;
  can_manage: boolean;
  has_outcomes_permission: boolean;
  groups: OutcomeGroupItem[];
  items: CourseOutcomeItem[];
}

export interface AssessmentSourceCandidate {
  source_type: OutcomeSourceType;
  source_id: string;
  type_label: string;
  title: string;
  max_points: number | null;
  meta: string;
  component_source_type?: string;
}

export interface ProgramOutcomeLinkRef {
  mapping_id?: string;
  course_id: string;
  course_version_id?: string | null;
  course_code: string;
  course_title: string;
  course_outcome_id: string;
  course_outcome_code: string;
  course_outcome_name: string;
}

export interface ProgramOutcomeItem {
  id: string;
  curriculum_id: string;
  curriculum_version_id?: string | null;
  code: string;
  title: string;
  name: string;
  description: string;
  group_id: string | null;
  group_name: string | null;
  aggregation_rule: OutcomeAggRule | null;
  is_required: boolean | null;
  status: 'ACTIVE' | 'INACTIVE';
  sort_order: number;
  is_legacy_unconfigured: boolean;
  linked_course_outcomes: ProgramOutcomeLinkRef[];
  linked_course_outcome_ids: string[];
  can_hard_delete: boolean;
  delete_block_reason: string | null;
}

export interface CurriculumOutcomesData {
  curriculum: {
    id: string;
    code: string;
    title: string;
    lifecycle_status: LifecycleStatus;
    version: string;
  };
  scope_version_id: string | null;
  versions: Array<{ id: string; version_number: number; version_label: string; status: string; published_at: string }>;
  groups: OutcomeGroupItem[];
  can_manage: boolean;
  program_outcomes: ProgramOutcomeItem[];
  subjects_with_outcomes: Array<{
    course_id: string;
    course_code: string;
    course_title: string;
    course_version_id: string | null;
    course_version_label: string | null;
    outcomes: Array<{
      id: string;
      course_id: string;
      course_code: string;
      course_title: string;
      code: string;
      name: string;
      description: string;
      eval_method: OutcomeEvalMethod | null;
      pass_threshold_pct: number | null;
      is_required: boolean | null;
      status: 'ACTIVE' | 'INACTIVE';
      is_legacy_unconfigured: boolean;
    }>;
  }>;
}

export interface OutcomeScoreBreakdownItem {
  source_type: string;
  source_id: string;
  parent_title?: string;
  title: string;
  earned_points: number | null;
  max_points: number;
  score_state: 'GRADED' | 'PENDING_GRADE' | 'MISSING';
}

export interface ClassOutcomeCell {
  outcome_id: string;
  eval_method: OutcomeEvalMethod | null;
  status: OutcomeResultStatus;
  computed_pct: number | null;
  earned_points: number | null;
  max_points: number | null;
  manual_status: 'NOT_EVALUATED' | 'PASSED' | 'FAILED' | null;
  instructor_comment: string;
  evidence_url: string;
  evidence_name: string;
  breakdown: OutcomeScoreBreakdownItem[];
  config_warning: string | null;
  is_finalized: boolean;
  has_source_drift: boolean;
  drift_detail: {
    finalized_status: OutcomeResultStatus;
    finalized_pct: number | null;
    latest_status: OutcomeResultStatus;
    latest_pct: number | null;
    detected_at: string;
    reason: string;
  } | null;
  evaluated_by_name: string | null;
  evaluated_at: string | null;
}

export interface ClassOutcomesData {
  class_id: string;
  class_code: string;
  has_outcomes: boolean;
  source: string;
  lock: {
    subject_class_id: string;
    status: 'OPEN' | 'FINALIZED';
    finalized_at: string | null;
    finalized_by_name: string | null;
    reopen_reason: string;
  };
  has_multi_class_conflicts: boolean;
  drift_count: number;
  capabilities: {
    can_evaluate: boolean;
    can_finalize: boolean;
    can_reopen: boolean;
  };
  summary: {
    total_students: number;
    total_outcomes: number;
    passed_all_mandatory: number;
    failed_mandatory: number;
    insufficient_or_pending: number;
    outcome_pass_rates: Array<{
      outcome_id: string;
      code: string;
      name: string;
      passed: number;
      failed: number;
      insufficient: number;
      not_evaluated: number;
      pass_rate_all_pct: number;
      pass_rate_evaluated_pct: number | null;
    }>;
  };
  outcomes: Array<{
    id: string;
    code: string;
    name: string;
    description: string;
    eval_method: OutcomeEvalMethod | null;
    pass_threshold_pct: number | null;
    is_required: boolean | null;
    status: 'ACTIVE' | 'INACTIVE';
    is_legacy_unconfigured?: boolean;
  }>;
  rows: Array<{
    student_id: string;
    student_code: string;
    full_name: string;
    email: string;
    overall_status: OutcomeResultStatus;
    multi_class_conflict: Array<{ class_id: string; class_code: string }> | null;
    cells: Record<string, ClassOutcomeCell>;
  }>;
}

export interface OutcomeEvaluationLogItem {
  id: string;
  subject_class_id: string;
  student_id: string;
  student_code?: string;
  student_name?: string;
  outcome_id: string;
  action: string;
  previous_status: string | null;
  new_status: string;
  previous_pct: number | null;
  new_pct: number | null;
  reason: string;
  actor_name: string | null;
  created_at: string;
}

export interface CohortOutcomesReportData {
  has_outcomes: boolean;
  cohort_id: string;
  require_mandatory_outcomes: boolean;
  config_synced_at: string | null;
  summary: {
    total_students: number;
    total_program_outcomes: number;
    required_program_outcomes: number;
    students_passed_mandatory: number;
    students_failed_mandatory: number;
    students_pending_mandatory: number;
    pass_rate_all_pct: number;
    pass_rate_evaluated_pct: number | null;
  };
  program_outcomes: Array<{
    id: string;
    code: string;
    name: string;
    aggregation_rule: OutcomeAggRule | null;
    is_required: boolean | null;
    status: string;
    is_legacy_unconfigured?: boolean;
  }>;
  program_outcome_stats: Array<{
    id: string;
    code: string;
    name: string;
    aggregation_rule: OutcomeAggRule | null;
    is_required: boolean | null;
    is_legacy_unconfigured: boolean;
    passed_count: number;
    failed_count: number;
    insufficient_count: number;
    not_evaluated_count: number;
    total_students: number;
    fully_evaluated_students: number;
    pass_rate_all_pct: number;
    pass_rate_evaluated_pct: number | null;
    linked_course_outcomes_count: number;
  }>;
  course_stats: Array<{
    course_id: string;
    course_code: string;
    course_title: string;
    outcomes_count: number;
    total_cells: number;
    passed_cells: number;
    evaluated_cells: number;
    pass_rate_all_pct: number;
    pass_rate_evaluated_pct: number | null;
  }>;
  students: Array<{
    student_id: string;
    student_code: string;
    full_name: string;
    email: string;
    passed_count: number;
    total_outcomes: number;
    mandatory_status: OutcomeResultStatus;
    missing_mandatory_outcomes: Array<{ id: string; code: string; name: string; status: OutcomeResultStatus }>;
    cells: Record<string, {
      program_outcome_id: string;
      status: OutcomeResultStatus;
      warning: string | null;
      evidence_items: Array<{
        class_id?: string;
        subject_class_id?: string;
        class_code?: string;
        course_id: string;
        course_code: string;
        course_title: string;
        subject_outcome_id: string;
        subject_outcome_code: string;
        subject_outcome_name: string;
        eval_method?: OutcomeEvalMethod | null;
        status: OutcomeResultStatus;
        computed_pct?: number | null;
        instructor_comment?: string;
        evidence_url?: string;
        breakdown?: OutcomeScoreBreakdownItem[];
        warning?: string;
      }>;
    }>;
  }>;
}

export interface CohortOutcomeSyncPreview {
  cohort_id: string;
  can_sync: boolean;
  block_reason: string | null;
  target_curriculum_version_id: string | null;
  diff: {
    program_outcomes_added: Array<{ code: string; name: string }>;
    program_outcomes_removed: Array<{ code: string; name: string }>;
    subject_outcomes_added: Array<{ code: string; name: string; course_code: string }>;
    subject_outcomes_removed: Array<{ code: string; name: string; course_code: string }>;
    links_before: number;
    links_after: number;
  };
}

export interface CohortCompletionCheckData {
  cohort_id: string;
  require_mandatory_outcomes: boolean;
  items: Array<{
    student_id: string;
    student_code: string;
    full_name: string;
    require_mandatory_outcomes: boolean;
    eligible_by_outcomes: boolean;
    all_mandatory_outcomes_passed: boolean;
    mandatory_status: OutcomeResultStatus;
    missing_mandatory_outcomes: Array<{ id: string; code: string; name: string; status: OutcomeResultStatus }>;
  }>;
}

export interface StudentCohortOutcomesItem {
  cohort_id: string;
  cohort_code: string;
  cohort_title: string;
  passed_count: number;
  total_outcomes: number;
  completion_pct: number;
  mandatory_status: OutcomeResultStatus;
  missing_mandatory_outcomes: Array<{ id: string; code: string; name: string; status: OutcomeResultStatus }>;
  outcomes: Array<{
    id: string;
    code: string;
    name: string;
    is_required: boolean | null;
    status: OutcomeResultStatus;
  }>;
}

export interface StudentClassOutcomesData {
  class_id: string;
  class_code?: string;
  course_title?: string;
  has_outcomes: boolean;
  passed_count: number;
  total_outcomes: number;
  completion_pct?: number;
  items: Array<{
    id: string;
    code: string;
    name: string;
    eval_method: OutcomeEvalMethod | null;
    pass_threshold_pct: number | null;
    is_required: boolean | null;
    status: OutcomeResultStatus;
    computed_pct: number | null;
    instructor_comment: string;
    related_activities: Array<{ type: 'ASSIGNMENT' | 'EXAM'; id: string; title: string; link: string }>;
  }>;
}

// ============================================================================
// Phase 1 Learning Intelligence (Cấu hình & Ánh xạ kiến thức)
// ============================================================================

export type LiProfileType = 'SYSTEM' | 'CUSTOM';
export type LiVersionStatus = 'DRAFT' | 'RESEARCH' | 'PUBLISHED' | 'DEPRECATED' | 'ARCHIVED';
export type LiEntitlementStatus = 'GRANTED' | 'REVOKED' | 'SUSPENDED';
export type LiConfigScopeType = 'SYSTEM' | 'TENANT' | 'CURRICULUM' | 'COURSE' | 'CLASS';
export type LiInheritanceMode = 'INHERIT' | 'CUSTOM' | 'DISABLED';
export type LiKcType = 'GROUP' | 'THEORY' | 'SKILL' | 'PRACTICAL' | 'APPLICATION' | 'COMPETENCY';
export type LiRelationType = 'PREREQUISITE' | 'RELATED' | 'EQUIVALENT' | 'PART_OF' | 'SUPPORTS_OUTCOME';
export type LiEvidenceSource =
  | 'LESSON_QUIZ'
  | 'VIDEO_QUIZ'
  | 'EXAM'
  | 'ASSIGNMENT'
  | 'DIAGNOSTIC'
  | 'ADAPTIVE_PRACTICE';

export interface LiKnowledgeTaxonomyItem {
  id: string;
  code: string;
  domain_code: string;
  name: string;
  version_number: number;
  version_label: string;
  status: LiVersionStatus;
  description: string;
  is_system: boolean;
  components_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface LiKnowledgeComponentItem {
  id: string;
  taxonomy_id: string;
  parent_id: string | null;
  stable_key: string;
  code: string;
  name: string;
  display_name: string;
  description: string;
  kc_type: LiKcType;
  is_assessable: boolean;
  sort_order: number;
  status: string;
  metadata?: Record<string, unknown>;
}

export interface LiKnowledgeRelationItem {
  id: string;
  taxonomy_id: string;
  from_kc_id: string;
  to_type: 'KC' | 'OUTCOME';
  to_kc_id: string | null;
  to_outcome_id: string | null;
  relation_type: LiRelationType;
  weight: number;
  note?: string;
}

export interface LiDimensionValueOption {
  code?: string;
  value?: string;
  label: string;
  group?: string;
  question_count?: number;
  full_test_count?: number;
}

export interface LiDimensionSchemaItem {
  key: string;
  label: string;
  required?: boolean;
  required_on_mapping?: boolean;
  multiple?: boolean;
  values?: LiDimensionValueOption[];
  options?: LiDimensionValueOption[];
}

export interface LiMasteryProfileItem {
  id: string;
  code: string;
  domain_code: string;
  name: string;
  description: string;
  profile_type: LiProfileType;
  distribution_scope: string;
  is_system: boolean;
  status: string;
  entitlement_status?: LiEntitlementStatus | null;
  latest_version?: {
    id: string;
    version_number: number;
    version_label: string;
    status: LiVersionStatus;
    taxonomy_id: string;
    model_compatibility?: Record<string, unknown>;
  } | null;
  versions_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface LiMasteryProfileVersionItem {
  id: string;
  profile_id: string;
  version_number: number;
  version_label: string;
  taxonomy_id: string;
  status: LiVersionStatus;
  dimensions_schema: LiDimensionSchemaItem[];
  evidence_policy: Record<string, unknown>;
  mastery_policy: Record<string, unknown>;
  aggregation_policy: Record<string, unknown>;
  recommendation_policy: Record<string, unknown>;
  display_policy: Record<string, unknown>;
  model_compatibility: Record<string, unknown>;
  published_at?: string | null;
  created_at?: string;
}

export interface LiProfileEntitlementItem {
  id: string;
  profile_id: string;
  status: LiEntitlementStatus;
  is_default: boolean;
  allowed_roles: string[];
  granted_at?: string | null;
  revoked_at?: string | null;
}

export interface LiConfigBindingItem {
  id: string;
  scope_type: LiConfigScopeType;
  scope_id: string;
  curriculum_id: string | null;
  li_enabled: boolean | null;
  inheritance_mode: LiInheritanceMode;
  emergency_disabled: boolean;
  profile_id: string | null;
  profile_version_id: string | null;
  taxonomy_id: string | null;
  kc_scope_ids: string[];
  evidence_sources: LiEvidenceSource[] | null;
  placement_enabled: boolean | null;
  recommendation_enabled: boolean | null;
  student_visibility_enabled: boolean | null;
  updated_at?: string;
}

export interface LiEffectiveConfigResult {
  enabled: boolean;
  disabled_reason: string | null;
  source_level: LiConfigScopeType | null;
  emergency_disabled: boolean;
  multi_curriculum_candidates?: Array<{ id: string; code: string; title: string }>;
  disambiguation_required?: boolean;
  context: {
    curriculum_id: string | null;
    course_id: string | null;
    class_id: string | null;
  };
  profile: {
    id: string;
    code: string;
    name: string;
    domain_code: string;
    profile_type: LiProfileType;
    entitlement_status: LiEntitlementStatus;
  } | null;
  profile_version: {
    id: string;
    version_number: number;
    version_label: string;
    status: LiVersionStatus;
    dimensions_schema: LiDimensionSchemaItem[];
    evidence_policy: Record<string, unknown>;
    mastery_policy: Record<string, unknown>;
    display_policy: Record<string, unknown>;
  } | null;
  taxonomy: {
    id: string;
    code: string;
    name: string;
    version_label: string;
    components: LiKnowledgeComponentItem[];
  } | null;
  kc_scope_ids: string[];
  evidence_sources: LiEvidenceSource[];
  placement_enabled: boolean;
  recommendation_enabled: boolean;
  student_visibility_enabled: boolean;
  inheritance_mode: LiInheritanceMode;
  class_snapshot?: {
    id: string;
    snapshot_number: number;
    enabled: boolean;
    profile_id: string;
    profile_version_id: string;
    pinned_at: string;
    pin_reason: string;
  } | null;
  chain?: Record<string, LiConfigBindingItem | null>;
}

export interface LiQuestionMappingSummary {
  mapped: boolean;
  primary_kc_id: string | null;
  primary_kc_code: string | null;
  primary_kc_name: string | null;
  dimensions: Record<string, string | string[]>;
  child_mapped_count: number;
}

export interface LiMappingRecord {
  id: string;
  target_type: 'QUESTION' | 'QUESTION_CHILD' | 'LESSON';
  target_id: string;
  child_question_id: string | null;
  mapping_version: number;
  primary_kc_id: string;
  primary_kc_stable_key: string;
  related_kc_ids: string[];
  dimensions: Record<string, string | string[]>;
  mapping_source: string;
  confirmation_status: string;
  is_locked_by_snapshot?: boolean;
  updated_at?: string;
}

export interface LiQuestionMappingDetail {
  li_enabled: boolean;
  effective_config: LiEffectiveConfigResult;
  question_id: string;
  question_type: QuestionType;
  parent_mapping: LiMappingRecord | null;
  child_mappings: Record<string, LiMappingRecord>;
}

export interface LiLessonMappingDetail {
  li_enabled: boolean;
  effective_config: LiEffectiveConfigResult;
  lesson_id: string;
  mappings: LiMappingRecord[];
}

export interface LiCourseMappingCoverage {
  li_enabled: boolean;
  profile_version_id: string | null;
  questions: {
    total: number;
    mapped: number;
    unmapped: number;
    coverage_pct: number;
  };
  lessons: {
    total: number;
    mapped: number;
    coverage_pct: number;
  };
  unmapped_interactions: number;
}

export interface LiCourseOverviewData {
  effective_config: LiEffectiveConfigResult;
  coverage: LiCourseMappingCoverage;
  classes: Array<{
    id: string;
    code: string;
    title: string;
    status: string;
    cohort_id: string | null;
    snapshot_id: string | null;
    snapshot_number: number | null;
    snapshot_enabled: boolean | null;
    snapshot_profile_id: string | null;
    snapshot_profile_version_id: string | null;
    snapshot_profile_name: string | null;
    snapshot_version_label: string | null;
    pinned_at: string | null;
  }>;
  interactions: {
    course_id: string;
    total_rows: number;
    effective_rows: number;
    regraded_rows: number;
    breakdown: Array<{
      grading_status: string;
      mapping_status: string;
      policy_eligibility: string;
      response_status: string;
      cnt: number;
    }>;
  };
}

export interface LiOutboxSummary {
  counts: {
    PENDING: number;
    LEASED?: number;
    PROCESSING?: number;
    COMPLETED?: number;
    DONE?: number;
    RETRY_WAIT?: number;
    FAILED?: number;
    DEAD_LETTER: number;
  };
  failed_jobs?: Array<{
    id: string;
    job_type: string;
    sequence_key: string;
    status: string;
    attempt_count: number;
    max_attempts: number;
    last_error_message?: string | null;
    created_at?: string;
    updated_at?: string;
  }>;
  recent_jobs: Array<{
    id: string;
    job_type: string;
    sequence_key: string;
    status: string;
    attempt_count: number;
    max_attempts: number;
    last_error: string | null;
    created_at: string;
    processed_at: string | null;
  }>;
}

export type LiProviderCode = 'EVIDENCE' | 'BKT' | 'DKT' | 'EXTERNAL';
export type LiMetricType = 'MASTERY_PROBABILITY' | 'OBSERVED_SCORE' | 'PREDICTED_CORRECTNESS' | 'RUBRIC_LEVEL';
export type LiPredictionStatus = 'NO_EVIDENCE' | 'PRELIMINARY' | 'CONFIDENT';
export type LiDataStatus = 'NO_EVIDENCE' | 'INSUFFICIENT_EVIDENCE' | 'EVALUATED' | 'PENDING' | 'STALE';
export type LiComputationStatus = 'UP_TO_DATE' | 'PENDING' | 'STALE';
export type LiCalibrationStatus = 'DIRECT_OBSERVATION' | 'CALIBRATED' | 'UNCALIBRATED_PRIOR';
export type LiEvidenceScope = 'CLASS' | 'PROFILE';
export type LiMasteryLevelCode = 'INSUFFICIENT_DATA' | 'NOT_MASTERED' | 'DEVELOPING' | 'BASIC' | 'PROFICIENT' | 'ADVANCED';
export type LiModelApprovalStatus = 'DRAFT' | 'RESEARCH' | 'APPROVED' | 'DEPRECATED' | 'ARCHIVED';
export type LiLicenseScope = 'INTERNAL_PROPRIETARY' | 'RESEARCH_NON_COMMERCIAL' | 'COMMERCIAL_APPROVED';

export interface LiProviderInfo {
  provider_code: LiProviderCode;
  name: string;
  description: string;
  runtime: string;
  output_metric_type: LiMetricType;
  supports_incremental: boolean;
  supports_replay: boolean;
  supported_evidence_types: string[];
  health: {
    healthy: boolean;
    provider_code: string;
    mode?: string;
    reason?: string;
  };
}

export interface LiModelVersionItem {
  id: string;
  provider_code: LiProviderCode;
  model_code: string;
  version_number: number;
  version_label: string;
  name: string;
  description: string;
  profile_id: string;
  profile_code?: string;
  profile_name?: string;
  taxonomy_id: string;
  taxonomy_code?: string;
  compatible_profile_version_ids: string[];
  supported_kc_stable_keys: string[];
  profile_kc_count?: number;
  covered_profile_kc_count?: number;
  kc_coverage_pct?: number;
  has_full_kc_coverage?: boolean;
  supported_evidence_types: string[];
  output_metric_type: LiMetricType;
  parameters: Record<string, unknown>;
  is_calibrated: boolean;
  approval_status: LiModelApprovalStatus;
  license_scope: LiLicenseScope;
  allow_production: boolean;
  is_default_for_profile: boolean;
  artifact_uri: string | null;
  evaluation_summary: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface LiAggregatedBucket {
  metric_type: LiMetricType | null;
  metric_value: number | null;
  observed_score_ratio?: number | null;
  prediction_status: LiPredictionStatus;
  data_status?: LiDataStatus;
  mastery_level_code: LiMasteryLevelCode;
  preliminary_level_code: LiMasteryLevelCode | null;
  total_kcs: number;
  assessed_kcs: number;
  confident_kcs: number;
  insufficient_kcs?: number;
  no_evidence_kcs?: number;
  coverage_pct: number;
  eligible_evidence_count: number;
  correct_evidence_count: number;
}

export interface LiMasteryKcState {
  kc_id: string;
  kc_stable_key: string;
  kc_code: string;
  kc_name: string;
  group_stable_key: string | null;
  group_name: string | null;
  metric_type: LiMetricType;
  metric_value: number | null;
  prediction_status: LiPredictionStatus;
  data_status?: LiDataStatus;
  computation_status?: LiComputationStatus;
  mastery_level_code: LiMasteryLevelCode;
  preliminary_level_code: LiMasteryLevelCode | null;
  eligible_evidence_count: number;
  correct_evidence_count: number;
  total_interactions_count: number;
  ungraded_count?: number;
  min_evidence_confident?: number;
  model_version_id?: string;
  is_calibrated?: boolean;
  calibration_status?: LiCalibrationStatus;
  remaining_evidence_needed?: number;
  observed_score_ratio: number | null;
  secondary_diagnostics?: Record<string, unknown>;
  updated_at?: string | null;
  last_occurred_at: string | null;
  class_scoped_evidence?: {
    total_interactions_count: number;
    eligible_evidence_count: number;
    correct_evidence_count: number;
  } | null;
}

export interface LiDimensionItemSummary {
  code: string;
  label: string;
  group: string | null;
  assessed_students?: number;
  observed_score: {
    metric_type: 'OBSERVED_SCORE';
    metric_value: number | null;
    prediction_status: LiPredictionStatus;
    data_status?: LiDataStatus;
    mastery_level_code: LiMasteryLevelCode;
    preliminary_level_code: LiMasteryLevelCode | null;
    eligible_evidence_count: number;
    correct_evidence_count: number;
  };
  kc_mastery: LiAggregatedBucket | null;
}

export interface LiDimensionGroupSummary {
  key: string;
  label: string;
  items: LiDimensionItemSummary[];
}

export interface LiProgressTimelinePoint {
  date: string;
  daily_interactions: number;
  daily_correct: number;
  daily_observed_ratio: number | null;
  cumulative_interactions: number;
  cumulative_correct: number;
  cumulative_observed_ratio: number | null;
  overall_metric_type: LiMetricType | null;
  overall_metric_value: number | null;
  assessed_kcs: number;
  confident_kcs: number;
  by_profile_group: Record<
    string,
    {
      code: string;
      label: string;
      metric_type: LiMetricType | null;
      metric_value: number | null;
      assessed_kcs: number;
      total_kcs: number;
    }
  >;
}

export interface LiEvidenceDrillDownItem {
  interaction_id: string;
  subject_class_id: string;
  occurred_at: string;
  recorded_at: string;
  source_type: LiEvidenceSource | string;
  assessment_id: string;
  assessment_title: string;
  attempt_id: string;
  attempt_number: number;
  question_id: string;
  child_question_id: string | null;
  bundle_id: string | null;
  kc_stable_key: string | null;
  kc_code: string | null;
  kc_name: string | null;
  dimensions: Array<{ key: string; label: string; value_code: string; value_label: string }>;
  evidence_type: string;
  response_status: string;
  grading_status: string;
  mapping_status: string;
  policy_eligibility: string;
  is_correct: number | null;
  earned_points: number | null;
  max_points: number | null;
  answer_revealed: boolean;
  hint_count: number;
  grading_revision: number;
  supersedes_interaction_id: string | null;
  data_origin: string;
}

export interface LiStudentMasteryView {
  enabled: boolean;
  student_view_enabled?: boolean;
  disabled_reason?: string;
  student_id?: string;
  evidence_scope?: LiEvidenceScope;
  filters?: { from: string | null; to: string | null };
  computation_status?: LiComputationStatus;
  computation_details?: {
    pending_jobs_count?: number;
    dead_letter_jobs_count?: number;
    ungraded_interactions_count?: number;
    unmapped_interactions_count?: number;
    needs_replay?: boolean;
  };
  data_status?: LiDataStatus;
  scope?: {
    profile_id: string;
    profile_code: string;
    profile_name: string;
    profile_version_id: string;
    profile_version_label: string;
    class_id: string | null;
    course_id: string | null;
  };
  model?: {
    id: string;
    provider_code?: LiProviderCode;
    model_code?: string;
    version_label: string;
    name?: string;
    metric_type: LiMetricType;
    is_calibrated: boolean;
    calibration_status?: LiCalibrationStatus;
    calibration_note?: string | null;
    approval_status?: LiModelApprovalStatus;
    license_scope?: LiLicenseScope;
    min_evidence_confident?: number;
  } | null;
  router?: {
    requested_provider_code: string;
    selected_provider_code: LiProviderCode;
    fallback_used: boolean;
    fallback_reason: string | null;
  };
  overall?: LiAggregatedBucket;
  by_taxonomy_group?: Array<LiAggregatedBucket & { code: string; label: string }>;
  by_profile_group?: Array<LiAggregatedBucket & { code: string; label: string }>;
  by_dimension?: Record<string, LiDimensionGroupSummary>;
  knowledge_items?: LiMasteryKcState[];
  mastered_items?: LiMasteryKcState[];
  needs_improvement_items?: LiMasteryKcState[];
  insufficient_data_items?: LiMasteryKcState[];
  progress_timeline?: LiProgressTimelinePoint[];
  evidence_items?: LiEvidenceDrillDownItem[];
  updated_at?: string | null;
  last_replayed_at?: string | null;
}

export interface LiClassKcSummaryItem {
  kc_id: string;
  kc_stable_key: string;
  kc_code: string;
  kc_name: string;
  group_stable_key: string | null;
  group_name: string | null;
  metric_type: LiMetricType;
  total_students: number;
  assessed_students: number;
  evaluated_students: number;
  insufficient_students: number;
  no_evidence_students: number;
  mastered_students: number;
  weak_students: number;
  mean_metric_value: number | null;
  observed_score_ratio: number | null;
  mastered_rate_pct: number | null;
  weak_rate_pct: number | null;
  eligible_evidence_count: number;
  correct_evidence_count: number;
  data_status: LiDataStatus;
  level_counts: Record<LiMasteryLevelCode, number>;
}

export interface LiClassMasteryOverview {
  enabled: boolean;
  disabled_reason?: string;
  class_id: string;
  class_code?: string;
  class_title?: string;
  student_count?: number;
  evidence_scope?: LiEvidenceScope;
  filters?: { from: string | null; to: string | null };
  updated_at?: string | null;
  computation_status?: LiComputationStatus;
  computation_summary?: {
    up_to_date_students: number;
    pending_students: number;
    stale_students: number;
    pending_jobs_count: number;
    dead_letter_jobs_count: number;
    ungraded_interactions_count: number;
    unmapped_interactions_count: number;
  };
  profile?: { id: string; code: string; name: string };
  profile_version?: {
    id: string;
    version_label: string;
    dimensions_schema?: LiDimensionSchemaItem[];
  };
  model?: LiStudentMasteryView['model'] | null;
  router?: LiStudentMasteryView['router'] | null;
  class_kpis?: {
    total_students: number;
    evaluated_students: number;
    insufficient_evidence_students: number;
    no_evidence_students: number;
    pending_or_stale_students: number;
    class_mean_metric_value: number | null;
    metric_type: LiMetricType;
    avg_kc_coverage_pct: number;
    need_support_count: number;
    total_eligible_evidence: number;
  };
  by_taxonomy_group?: Array<LiAggregatedBucket & { code: string; label: string }>;
  by_profile_group?: Array<LiAggregatedBucket & { code: string; label: string }>;
  by_dimension?: Record<string, LiDimensionGroupSummary>;
  kc_summaries?: LiClassKcSummaryItem[];
  students_needing_support?: Array<{
    student_id: string;
    student_code: string;
    full_name: string;
    overall: LiAggregatedBucket;
    data_status: LiDataStatus;
    computation_status: LiComputationStatus;
    weak_kc_count: number;
    weak_kcs: Array<{
      kc_stable_key: string;
      kc_code: string;
      kc_name: string;
      metric_value: number | null;
      data_status: LiDataStatus;
      mastery_level_code: LiMasteryLevelCode;
      preliminary_level_code: LiMasteryLevelCode | null;
      eligible_evidence_count: number;
    }>;
  }>;
  students?: Array<{
    student_id: string;
    student_code: string;
    full_name: string;
    overall: LiAggregatedBucket;
    data_status?: LiDataStatus;
    computation_status?: LiComputationStatus;
    updated_at?: string | null;
    weak_kc_count?: number;
    mastered_kc_count?: number;
    by_profile_group?: Array<LiAggregatedBucket & { code: string; label: string }>;
    knowledge_items?: LiMasteryKcState[];
  }>;
}

export interface LiAiArtifactItem {
  artifact_id: string;
  provider_code: string;
  model_code: string;
  version_label: string;
  name: string;
  profile_code: string;
  taxonomy_code: string;
  supported_kc_count: number;
  supported_kc_stable_keys: string[];
  output_metric_type: LiMetricType;
  dataset_origin: string;
  dataset_version?: string;
  license_scope: LiLicenseScope;
  allow_production: boolean;
  weights_loaded: boolean;
  vocab_kc_count: number;
  evaluation_summary?: {
    dataset_origin?: string;
    best_epoch?: number;
    n_test_students?: number;
    dkt?: Record<string, number | null>;
    bkt_calibrated?: Record<string, number | null>;
    majority_baseline?: Record<string, number | null>;
  };
}

export interface LiAiArtifactsResponse {
  connected: boolean;
  reason?: string | null;
  items: LiAiArtifactItem[];
}

export interface LiShadowEvaluateResult {
  executed: boolean;
  shadow_only: boolean;
  comparison_granularity?: 'KNOWLEDGE_COMPONENT' | 'EXAM_PART';
  class_id: string;
  class_code?: string;
  license_notice?: string;
  reason?: string;
  model?: Partial<LiModelVersionItem>;
  summary: {
    student_count: number;
    comparable_kc_pairs: number;
    mean_abs_delta: number | null;
  };
  students: Array<{
    student_id: string;
    student_code: string;
    full_name: string;
    bkt_overall: LiAggregatedBucket;
    shadow_overall: LiAggregatedBucket;
    comparisons: Array<Record<string, unknown>>;
  }>;
}

export type LiPracticeSessionKind = 'DIAGNOSTIC' | 'PRACTICE';
export type LiPracticeSessionStatus = 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED';

export interface LiFocusAreaItem {
  kc_id: string;
  kc_stable_key: string;
  kc_name: string;
  group_stable_key: string | null;
  group_name: string | null;
  data_status: LiDataStatus;
  mastery_level_code: LiMasteryLevelCode;
  metric_value: number | null;
  eligible_evidence_count: number;
  remaining_evidence_needed: number;
  priority_score: number;
  reason_code: string;
  reason_label: string;
  available_question_count: number;
  prerequisite_for: string[];
}

export interface LiRecommendedLessonItem {
  lesson_id: string;
  title: string;
  chapter_title: string;
  duration_minutes: number;
  progress_status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  priority_score: number;
  target_kcs: Array<{ kc_stable_key: string; kc_name: string }>;
  reason_label: string;
}

export interface LiRecommendedDrillItem {
  drill_key: string;
  title: string;
  subtitle: string;
  reason_label: string;
  target_kc_stable_keys: string[];
  group_stable_key: string | null;
  dimension_key: string | null;
  dimension_value: string | null;
  recommended_question_count: number;
  available_question_count: number;
}

export interface LiPracticeSessionSummary {
  id: string;
  session_kind: LiPracticeSessionKind;
  status: LiPracticeSessionStatus;
  title: string;
  target_kc_stable_keys: string[];
  target_dimension: Record<string, string>;
  difficulty_strategy: string;
  total_items: number;
  answered_items: number;
  correct_items: number;
  earned_points: number;
  max_points: number;
  accuracy_pct: number | null;
  started_at: string;
  completed_at: string | null;
  updated_at: string;
}

export interface LiStudentRecommendationsResponse {
  enabled: boolean;
  student_view_enabled?: boolean;
  diagnostic_enabled?: boolean;
  recommendations_enabled?: boolean;
  disabled_reason?: string | null;
  class_id?: string;
  course_id?: string;
  profile_id?: string;
  profile_name?: string;
  dimensions_schema?: LiDimensionSchemaItem[];
  available_safe_questions_count?: number;
  availability_by_kc?: Record<string, number>;
  diagnostic?: {
    status: 'DISABLED' | 'NO_QUESTIONS' | 'IN_PROGRESS' | 'COMPLETED' | 'RECOMMENDED' | 'OPTIONAL';
    active_session_id: string | null;
    completed_session_id: string | null;
    completed_at: string | null;
    available_question_count: number;
    recommended_question_count: number;
    no_evidence_ratio: number;
  };
  active_session?: LiPracticeSessionSummary | null;
  focus_areas?: LiFocusAreaItem[];
  recommended_lessons?: LiRecommendedLessonItem[];
  recommended_drills?: LiRecommendedDrillItem[];
  recent_sessions?: LiPracticeSessionSummary[];
}

export interface LiPracticeSessionItemDto {
  id: string;
  item_order: number;
  question_type: QuestionType;
  primary_kc_stable_key: string | null;
  primary_kc_name?: string | null;
  dimensions: Record<string, string>;
  selection_reason: string;
  status: 'PENDING' | 'SUBMITTED' | 'SKIPPED';
  max_points: number;
  is_correct: boolean | null;
  earned_points: number | null;
  answer_revealed: boolean;
  response_time_ms: number | null;
  submitted_at: string | null;
  question: QuestionSpec;
  response: Record<string, unknown> | null;
  grade: {
    is_correct: boolean | null;
    grading_status: string;
    earned_points: number;
    max_points: number;
    feedback: string;
    correct_answer?: Record<string, unknown>;
    explanation?: string;
  } | null;
}

export interface LiPracticeSessionDetailDto extends LiPracticeSessionSummary {
  class_id: string;
  course_id: string;
  profile_id: string;
  profile_code: string | null;
  profile_name: string | null;
  dimensions_schema: LiDimensionSchemaItem[];
  result_summary?: {
    overall_before?: {
      metric_value: number | null;
      observed_score_ratio?: number | null;
      data_status?: LiDataStatus;
      mastery_level_code?: LiMasteryLevelCode;
      assessed_kcs?: number;
      total_kcs?: number;
      eligible_evidence_count?: number;
      correct_evidence_count?: number;
    } | null;
    overall_after?: {
      metric_value: number | null;
      observed_score_ratio?: number | null;
      data_status?: LiDataStatus;
      mastery_level_code?: LiMasteryLevelCode;
      assessed_kcs?: number;
      total_kcs?: number;
      eligible_evidence_count?: number;
      correct_evidence_count?: number;
    } | null;
    kc_changes?: Array<{
      kc_stable_key: string;
      kc_name: string;
      group_name: string | null;
      before_value: number | null;
      after_value: number | null;
      delta: number | null;
      before_level_code: LiMasteryLevelCode;
      after_level_code: LiMasteryLevelCode;
      before_data_status: LiDataStatus;
      after_data_status: LiDataStatus;
      before_evidence_count?: number;
      after_evidence_count?: number;
      after_correct_count?: number;
      session_total_items?: number;
      session_answered_count?: number;
      session_correct_count?: number;
      session_excluded_revealed_count?: number;
    }>;
  };
  items: LiPracticeSessionItemDto[];
}





