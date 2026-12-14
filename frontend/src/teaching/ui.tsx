import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { extractImageUrlCandidates, isSafeImageDataUrl, normalizeImageUrl } from '../../../shared/imageUrl.mjs';
import { ApiHttpError } from '../api/elearningClient';
import { ThemeMode } from '../types/elearning';
import { IconGraduation, IconMoon, IconSun, IconX } from './components/Icons';
import { MultiSearchSelect, SearchableSelect, UiSelect } from './components/SearchableSelect';
export { MultiSearchSelect, SearchableSelect, UiSelect };
export type { SelectOption, UiSelectChangeEvent, UiSelectProps } from './components/SearchableSelect';

// ------------------------------------------------------------------ formatting

const TZ = 'Asia/Ho_Chi_Minh';
export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
export const fmtTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '—';
export const fmtDateTime = (iso?: string | null) => (iso ? `${fmtTime(iso)} · ${fmtDate(iso)}` : '—');
export const fmtWeekday = (iso: string) =>
  new Date(iso).toLocaleDateString('vi-VN', { timeZone: TZ, weekday: 'long' });
export const fmtBytes = (n?: number | null) =>
  !n ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;
export const fmtPct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n.toLocaleString('vi-VN')}%`);
export const fmtMoney = (n: number | null | undefined) =>
  n === null || n === undefined ? '0 ₫' : `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;
/** Ngày hôm nay theo giờ Việt Nam (YYYY-MM-DD). */
export const todayVn = (offsetDays = 0) =>
  new Date(Date.now() + offsetDays * 86400000).toLocaleDateString('en-CA', { timeZone: TZ });

/** Chuyển ISO timestamp sang YYYY-MM-DDTHH:mm (giờ Việt Nam) cho input datetime-local. */
export const toDateTimeLocal = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const datePart = d.toLocaleDateString('en-CA', { timeZone: TZ });
  const timePart = d.toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
  return `${datePart}T${timePart}`;
};

/** Chuyển giá trị input datetime-local (YYYY-MM-DDTHH:mm, giờ Việt Nam) sang ISO UTC string. */
export const fromDateTimeLocal = (localVal?: string | null): string | null => {
  const v = (localVal || '').trim();
  if (!v) return null;
  const isoCandidate = v.length === 16 ? `${v}:00+07:00` : v;
  const parsed = Date.parse(isoCandidate);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
};

/** Hiển thị tên lớp rõ ràng, phân biệt với tên khóa học gốc khi trùng tên. */
export function displayClassTitle(cls: { code: string; title: string; course?: { title: string } | null }): string {
  const code = (cls.code || '').trim();
  const title = (cls.title || '').trim();
  if (!code) return title;
  if (!title) return `Lớp ${code}`;
  if (title.toLowerCase().includes(code.toLowerCase())) return title;
  if (cls.course && title === cls.course.title.trim()) {
    return `Lớp ${code} — ${title}`;
  }
  return `Lớp ${code} · ${title}`;
}

export function errMsg(err: unknown): string {
  if (err instanceof ApiHttpError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Đã xảy ra lỗi. Vui lòng thử lại.';
}

// ------------------------------------------------------------------ hooks

export function useAsync<T>(fn: () => Promise<T>, deps: React.DependencyList) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const load = useCallback(() => {
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    fn()
      .then((d) => {
        if (id === seq.current) setData(d);
      })
      .catch((e) => {
        if (id === seq.current) setError(e instanceof Error ? e : new Error(errMsg(e)));
      })
      .finally(() => {
        if (id === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    load();
  }, [load]);
  return { data, setData, error, loading, reload: load };
}

/** Cảnh báo khi rời trang nếu còn dữ liệu chưa lưu. */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return undefined;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
}

// ------------------------------------------------------------------ toast

type Toast = { id: number; tone: 'success' | 'error' | 'info'; title: string; detail?: string };
const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), t.tone === 'error' ? 7000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="t-toasts" aria-live="polite" role="status">
        {toasts.map((t) => (
          <div key={t.id} className={`t-toast t-toast--${t.tone}`}>
            <strong>{t.title}</strong>
            {t.detail && <span>{t.detail}</span>}
            <button type="button" className="t-icon-btn" aria-label="Đóng thông báo" onClick={() => setToasts((p) => p.filter((x) => x.id !== t.id))}>
              <IconX size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
};

// ------------------------------------------------------------------ primitives

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet';
  loading?: boolean;
  small?: boolean;
  icon?: React.ReactNode;
  iconRight?: React.ReactNode;
};
export const Btn: React.FC<BtnProps> = ({
  variant = 'secondary',
  loading,
  small,
  icon,
  iconRight,
  className = '',
  children,
  disabled,
  type = 'button',
  ...rest
}) => (
  <button
    type={type}
    className={`t-btn t-btn--${variant}${small ? ' t-btn--small' : ''}${className ? ` ${className}` : ''}`}
    disabled={disabled || loading}
    aria-busy={loading || undefined}
    {...rest}
  >
    {loading ? (
      'Đang xử lý…'
    ) : (
      <>
        {icon && (
          <span className="t-btn__icon" aria-hidden="true">
            {icon}
          </span>
        )}
        {children}
        {iconRight && (
          <span className="t-btn__icon" aria-hidden="true">
            {iconRight}
          </span>
        )}
      </>
    )}
  </button>
);

export const PageHeader: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumb?: React.ReactNode;
}> = ({ title, subtitle, actions, breadcrumb }) => (
  <header className="t-page-header">
    <div>
      {breadcrumb && <nav className="t-breadcrumb" aria-label="Vị trí">{breadcrumb}</nav>}
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
    {actions && <div className="t-actions">{actions}</div>}
  </header>
);

export const Card: React.FC<{ title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; padded?: boolean }> = ({
  title,
  actions,
  children,
  className = '',
  padded = true,
}) => (
  <section className={`t-card ${padded ? '' : 't-card--flush'} ${className}`}>
    {(title || actions) && (
      <div className="t-card__head">
        {title && <h2>{title}</h2>}
        {actions && <div className="t-actions">{actions}</div>}
      </div>
    )}
    {children}
  </section>
);

export const StatCard: React.FC<{ label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'default' | 'warning' | 'danger' | 'success'; icon?: React.ReactNode }> = ({
  label,
  value,
  hint,
  tone = 'default',
  icon,
}) => (
  <div className={`t-stat t-stat--${tone}`}>
    <div className="t-stat__head">
      <span className="t-stat__label">{label}</span>
      {icon && (
        <span className={`edu-symbol edu-symbol--${tone === 'default' ? 'primary' : tone}`} aria-hidden="true">
          {icon}
        </span>
      )}
    </div>
    <strong className="t-stat__value tabular-nums">{value}</strong>
    {hint && <span className="t-stat__hint">{hint}</span>}
  </div>
);

export const Loading: React.FC<{ label?: string; rows?: number }> = ({ label = 'Đang tải dữ liệu…', rows = 3 }) => (
  <div className="t-loading" role="status" aria-live="polite">
    <span className="sr-only">{label}</span>
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="t-skeleton" style={{ width: `${92 - i * 14}%` }} />
    ))}
  </div>
);

export const ErrorState: React.FC<{ error: unknown; onRetry?: () => void }> = ({ error, onRetry }) => {
  const forbidden = error instanceof ApiHttpError && (error.status === 403 || error.status === 404);
  return (
    <div className="t-state t-state--error" role="alert">
      <strong>{forbidden ? 'Không thể truy cập' : 'Không tải được dữ liệu'}</strong>
      <p>{errMsg(error)}</p>
      {onRetry && !forbidden && <Btn onClick={onRetry}>Thử lại</Btn>}
    </div>
  );
};

export const EmptyState: React.FC<{ title: string; text?: string; action?: React.ReactNode; icon?: React.ReactNode }> = ({ title, text, action, icon }) => (
  <div className="t-state">
    <span className="edu-symbol edu-symbol--primary t-state__icon" aria-hidden="true">
      {icon ?? (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M8 10h8M8 14h5" />
        </svg>
      )}
    </span>
    <strong>{title}</strong>
    {text && <p>{text}</p>}
    {action}
  </div>
);

/** Trạng thái thống nhất khi tính năng Chuẩn đầu ra đang được cập nhật. */
export const OutcomesUpdatingPanel: React.FC<{ title?: string }> = ({ title = 'Chuẩn đầu ra' }) => (
  <Card title={title} actions={<Tone tone="warning">Đang cập nhật</Tone>}>
    <EmptyState
      title="Tính năng Chuẩn đầu ra đang cập nhật"
      text="Phần cấu hình và theo dõi chuẩn đầu ra đang được nâng cấp và sẽ mở lại ở bản cập nhật tiếp theo."
    />
  </Card>
);

const LABELS: Record<string, Record<string, [string, string]>> = {
  course: {
    DRAFT: ['Bản nháp', 'warning'],
    PUBLISHED: ['Đã xuất bản', 'success'],
    ARCHIVED: ['Đã lưu trữ', 'muted'],
    INACTIVE: ['Ngừng hoạt động', 'danger'],
  },
  lesson: {
    DRAFT: ['Bản nháp', 'neutral'],
    PUBLISHED: ['Đã xuất bản', 'success'],
    ARCHIVED: ['Đã lưu trữ', 'muted'],
  },
  class: {
    DRAFT: ['Bản nháp', 'warning'],
    UPCOMING: ['Sắp diễn ra', 'info'],
    ACTIVE: ['Đang học', 'success'],
    COMPLETED: ['Đã kết thúc', 'accent'],
    CANCELLED: ['Đã hủy', 'danger'],
    ARCHIVED: ['Đã lưu trữ', 'muted'],
  },
  attendanceState: {
    NOT_STARTED: ['Chưa diễn ra', 'neutral'],
    NEEDS_ATTENDANCE: ['Chưa điểm danh', 'warning'],
    SAVED: ['Đã điểm danh', 'success'],
    LOCKED: ['Đã chốt', 'info'],
    CANCELLED: ['Đã hủy', 'danger'],
  },
  attendance: {
    PRESENT: ['Có mặt', 'success'],
    LATE: ['Đi muộn', 'warning'],
    EXCUSED_ABSENCE: ['Vắng có phép', 'info'],
    UNEXCUSED_ABSENCE: ['Vắng', 'danger'],
    NOT_MARKED: ['Chưa điểm danh', 'neutral'],
  },
  log: {
    AWAITING_CONFIRMATION: ['Chờ xác nhận', 'warning'],
    OVERDUE_UNCONFIRMED: ['Quá hạn 24 giờ', 'danger'],
    CONFIRMED: ['Đã xác nhận', 'success'],
    CONFIRMED_LATE: ['Xác nhận muộn', 'info'],
  },
  delivery: {
    OFFLINE: ['Trực tiếp', 'neutral'],
    ONLINE: ['Trực tuyến', 'neutral'],
    HYBRID: ['Kết hợp', 'neutral'],
  },
  staffRole: {
    PRIMARY_INSTRUCTOR: ['Giảng viên chính', 'neutral'],
    CO_INSTRUCTOR: ['Đồng giảng dạy', 'neutral'],
    TEACHING_ASSISTANT: ['Trợ giảng', 'neutral'],
  },
  virtualAttendance: {
    PRESENT: ['Có mặt đủ điều kiện', 'success'],
    LATE: ['Tham gia muộn', 'warning'],
    PARTIAL: ['Tham gia một phần', 'warning'],
    ABSENT: ['Vắng mặt', 'danger'],
    EXCUSED: ['Vắng có phép', 'info'],
    UNKNOWN: ['Chưa xác định danh tính', 'warning'],
    MANUAL_REVIEW: ['Cần giảng viên xác nhận', 'warning'],
  },
  syncStatus: {
    IDLE: ['Chưa đồng bộ', 'neutral'],
    WAITING_PROVIDER_DATA: ['Đang chờ dữ liệu từ nền tảng', 'info'],
    SYNCING: ['Đang đồng bộ thời gian thực', 'info'],
    ATTENDANCE_CALCULATED: ['Đã tính điểm danh tự động', 'success'],
    NEEDS_REVIEW: ['Cần giảng viên đối soát', 'warning'],
    CONFIRMED: ['Đã xác nhận & chốt điểm danh', 'success'],
    QUEUED: ['Đang chờ xử lý', 'neutral'],
    RUNNING: ['Đang chạy', 'info'],
    COMPLETED: ['Hoàn tất', 'success'],
    FAILED: ['Thất bại', 'danger'],
    PROCESSED: ['Đã xử lý', 'success'],
    IGNORED: ['Đã bỏ qua', 'muted'],
  },
  questionType: {
    SINGLE_CHOICE: ['Trắc nghiệm 1 đáp án', 'info'],
    MULTIPLE_CHOICE: ['Nhiều lựa chọn', 'info'],
    TRUE_FALSE: ['Đúng / Sai', 'neutral'],
    FILL_BLANK: ['Điền khuyết', 'warning'],
    SHORT_ANSWER: ['Tự luận', 'neutral'],
    ORDERING: ['Sắp xếp từ / câu', 'info'],
    MATCHING: ['Ghép đôi', 'success'],
    QUESTION_GROUP: ['Câu hỏi chùm', 'warning'],
  },
  difficulty: {
    EASY: ['Dễ', 'success'],
    MEDIUM: ['Trung bình', 'info'],
    HARD: ['Khó', 'warning'],
    VERY_HARD: ['Rất khó', 'danger'],
  },
  submissionType: {
    ONLINE_DIRECT: ['Làm trực tiếp trên phần mềm', 'success'],
    MIXED: ['Tổng hợp (Trực tiếp + Link/Tệp)', 'info'],
    BOTH: ['Văn bản hoặc Liên kết/Tệp', 'info'],
    TEXT: ['Văn bản trực tuyến', 'neutral'],
    LINK: ['Liên kết (Link)', 'neutral'],
    FILE: ['Tệp đính kèm', 'neutral'],
  },
  reportStatus: {
    OPEN: ['Chờ xử lý', 'warning'],
    DISMISSED: ['Đã bỏ qua', 'muted'],
    ACTIONED: ['Đã xử lý', 'success'],
    RESOLVED: ['Đã xử lý', 'success'],
  },
  sessionStatus: {
    SCHEDULED: ['Đã lên lịch', 'info'],
    COMPLETED: ['Đã kết thúc', 'success'],
    CANCELLED: ['Đã hủy', 'danger'],
  },
  liveStatus: {
    NOT_STARTED: ['Chưa bắt đầu', 'neutral'],
    LIVE: ['Đang diễn ra trực tiếp', 'success'],
    ENDED: ['Đã kết thúc', 'muted'],
  },
  virtualProvider: {
    ZOOM: ['Zoom Meeting', 'info'],
    GOOGLE_MEET: ['Google Meet', 'success'],
    MICROSOFT_TEAMS: ['Microsoft Teams', 'info'],
    EXTERNAL: ['Link phòng học ngoài', 'neutral'],
  },
  curriculum: {
    DRAFT: ['Bản nháp', 'neutral'],
    ACTIVE: ['Đang áp dụng', 'success'],
    ARCHIVED: ['Đã lưu trữ', 'muted'],
  },
  cohort: {
    DRAFT: ['Bản nháp', 'warning'],
    PLANNING: ['Đang lập kế hoạch', 'info'],
    ACTIVE: ['Đang đào tạo', 'success'],
    COMPLETED: ['Đã hoàn thành', 'accent'],
    ARCHIVED: ['Đã lưu trữ', 'muted'],
  },
  enrollmentSource: {
    COHORT_SYNCED: ['Theo Lớp khóa học', 'info'],
    ACADEMIC_ASSIGNED: ['Giáo vụ phân công', 'neutral'],
    MAKEUP: ['Học bù', 'warning'],
    RETAKE: ['Học lại', 'danger'],
    SUPPLEMENTAL: ['Bổ sung riêng', 'success'],
  },
  cohortStudent: {
    ACTIVE: ['Đang học', 'success'],
    WITHDRAWN: ['Đã rút tên', 'danger'],
    TRANSFERRED: ['Đã chuyển lớp khóa', 'warning'],
    COMPLETED: ['Đã hoàn thành', 'info'],
  },
  examStatus: {
    DRAFT: ['Bản nháp', 'neutral'],
    PUBLISHED: ['Đang mở', 'success'],
    CLOSED: ['Đã đóng', 'muted'],
  },
  gradingStatus: {
    IN_PROGRESS: ['Đang làm bài', 'warning'],
    PENDING_MANUAL: ['Chờ chấm tự luận', 'warning'],
    AUTO_GRADED: ['Đã tự động chấm', 'success'],
    SUBMITTED: ['Chờ chấm điểm', 'warning'],
    GRADED: ['Đã chấm điểm', 'success'],
    RETURNED: ['Yêu cầu chỉnh sửa', 'danger'],
    DRAFT: ['Bản nháp', 'neutral'],
    NOT_SUBMITTED: ['Chưa nộp', 'muted'],
  },
  leaveStatus: {
    PENDING: ['Chờ duyệt', 'warning'],
    APPROVED: ['Đã duyệt', 'success'],
    REJECTED: ['Từ chối', 'danger'],
    CANCELLED: ['Đã hủy', 'muted'],
  },
  leaveReason: {
    SICK: ['Ốm đau / Y tế', 'warning'],
    ILLNESS: ['Ốm đau / Y tế', 'warning'],
    FAMILY: ['Việc gia đình', 'info'],
    OFFICIAL_DUTY: ['Công tác / Làm việc', 'neutral'],
    WORK: ['Công tác / Làm việc', 'neutral'],
    ACADEMIC_CONFLICT: ['Trùng lịch học/thi', 'warning'],
    OTHER: ['Lý do khác', 'neutral'],
  },
  appealStatus: {
    PENDING: ['Chờ xem xét', 'warning'],
    UNDER_REVIEW: ['Đang xử lý', 'info'],
    APPROVED: ['Chấp thuận điều chỉnh', 'success'],
    REJECTED: ['Từ chối phúc khảo', 'danger'],
  },
  forumCategory: {
    QA: ['Hỏi đáp bài học', 'info'],
    DISCUSSION: ['Thảo luận chuyên môn', 'neutral'],
    ANNOUNCEMENT: ['Thông báo giảng viên', 'warning'],
    EXPERIENCE: ['Chia sẻ kinh nghiệm', 'success'],
  },
  lifecycleStatus: {
    DRAFT: ['Đang biên soạn', 'info'],
    PENDING_APPROVAL: ['Chờ duyệt', 'warning'],
    PUBLISHED: ['Đã ban hành', 'success'],
    DEPRECATED: ['Ngừng áp dụng', 'danger'],
  },
  curriculumLifecycleStatus: {
    DRAFT: ['Bản nháp', 'info'],
    PENDING_APPROVAL: ['Chờ duyệt', 'warning'],
    PUBLISHED: ['Đã ban hành', 'success'],
    DEPRECATED: ['Ngừng áp dụng', 'danger'],
  },
  roomType: {
    THEORY_ROOM: ['Phòng lý thuyết', 'neutral'],
    COMPUTER_LAB: ['Phòng máy', 'info'],
    ONLINE: ['Trực tuyến', 'success'],
  },
  assessmentSource: {
    ATTENDANCE: ['Điểm danh', 'info'],
    ASSIGNMENT: ['Bài tập', 'info'],
    EXAM: ['Bài kiểm tra', 'warning'],
    EXAM_MATRIX: ['Ma trận đề', 'warning'],
    MANUAL: ['Nhập tay', 'neutral'],
  },
  resourceUsage: {
    MANDATORY: ['Bắt buộc', 'warning'],
    REFERENCE: ['Tham khảo', 'info'],
  },
  programType: {
    INSTRUCTOR_LED: ['Có lớp & Giảng viên', 'success'],
    SELF_PACED: ['Tự học trực tuyến', 'info'],
  },
  scheduleState: {
    UNSCHEDULED: ['Chưa xếp lịch', 'muted'],
    DRAFT: ['Bản nháp TKB', 'warning'],
    PUBLISHED: ['Đã công bố', 'success'],
  },
  sessionKind: {
    REGULAR: ['Chính khóa', 'neutral'],
    MAKEUP: ['Dạy bù', 'warning'],
  },
  hourCategory: {
    THEORY: ['Lý thuyết', 'neutral'],
    PRACTICE: ['Thực hành', 'info'],
    ONLINE: ['Trực tuyến', 'success'],
  },
  timesheetStatus: {
    DRAFT: ['Bản nháp', 'neutral'],
    PENDING_TEACHER: ['Chờ GV xác nhận', 'warning'],
    DISPUTED: ['GV phản hồi sai sót', 'danger'],
    TEACHER_CONFIRMED: ['GV đã xác nhận', 'info'],
    APPROVED: ['Đã duyệt', 'success'],
    LOCKED: ['Đã khóa & Chuyển Tài chính', 'success'],
  },
  stageType: {
    SEMESTER: ['Học kỳ', 'info'],
    PHASE: ['Giai đoạn', 'neutral'],
    CUSTOM: ['Tùy chỉnh', 'neutral'],
  },
  assetWorkflow: {
    DRAFT: ['Bản nháp', 'neutral'],
    REVIEW: ['Chờ thẩm định', 'warning'],
    APPROVED: ['Đã duyệt (chờ công bố)', 'info'],
    OFFICIAL: ['Chính thức', 'success'],
    REJECTED: ['Trả sửa', 'danger'],
    ARCHIVED: ['Đã lưu trữ', 'muted'],
  },
  classOrigin: {
    COHORT_LINKED: ['Thuộc Lớp khóa', 'info'],
    STANDALONE: ['Ngoài khung (dữ liệu cũ)', 'warning'],
  },
  bankScope: {
    TEACHING_BANK: ['Ngân hàng Giảng dạy', 'info'],
    EXAM_BANK: ['Kho Đề thi', 'warning'],
  },
  assetPermissionRole: {
    OWNER: ['Chủ sở hữu', 'success'],
    CO_AUTHOR: ['Đồng biên soạn', 'info'],
    CONTRIBUTOR: ['Cộng tác biên soạn', 'info'],
    CONSUMER: ['Người sử dụng', 'neutral'],
    APPROVER: ['Người phê duyệt', 'warning'],
  },
  shareMode: {
    LINK_USE: ['Dùng liên kết gốc', 'info'],
    INDEPENDENT_COPY: ['Sao chép độc lập', 'neutral'],
    CO_AUTHOR: ['Đồng biên soạn', 'success'],
  },
  bloomLevel: {
    REMEMBER: ['Nhớ', 'neutral'],
    UNDERSTAND: ['Hiểu', 'info'],
    APPLY: ['Vận dụng', 'info'],
    ANALYZE: ['Phân tích', 'warning'],
    EVALUATE: ['Đánh giá', 'warning'],
    CREATE: ['Sáng tạo', 'success'],
  },
  liProfileType: {
    SYSTEM: ['Hồ sơ hệ thống', 'info'],
    CUSTOM: ['Hồ sơ tùy chỉnh', 'neutral'],
  },
  liVersionStatus: {
    DRAFT: ['Bản nháp', 'neutral'],
    RESEARCH: ['Nghiên cứu', 'warning'],
    PUBLISHED: ['Đã phát hành', 'success'],
    DEPRECATED: ['Ngừng dùng mới', 'warning'],
    ARCHIVED: ['Đã lưu trữ', 'muted'],
  },
  liEntitlementStatus: {
    GRANTED: ['Đang cấp quyền', 'success'],
    SUSPENDED: ['Tạm khóa', 'warning'],
    REVOKED: ['Đã thu hồi', 'danger'],
  },
  liDomain: {
    ENGLISH: ['Tiếng Anh', 'info'],
    PROGRAMMING: ['Lập trình & CNTT', 'info'],
    MATH: ['Toán học', 'info'],
    GENERAL: ['Đa lĩnh vực', 'neutral'],
  },
  liKcType: {
    GROUP: ['Nhóm kiến thức', 'neutral'],
    THEORY: ['Kiến thức lý thuyết', 'neutral'],
    SKILL: ['Kỹ năng', 'info'],
    PRACTICAL: ['Thực hành', 'warning'],
    APPLICATION: ['Năng lực vận dụng', 'success'],
    COMPETENCY: ['Năng lực vận dụng', 'success'],
  },
  liRelationType: {
    PREREQUISITE: ['Tiên quyết', 'warning'],
    RELATED: ['Liên quan', 'neutral'],
    EQUIVALENT: ['Tương đương', 'info'],
    PART_OF: ['Thành phần của', 'neutral'],
    SUPPORTS_OUTCOME: ['Hỗ trợ chuẩn đầu ra', 'success'],
  },
  liConfigScope: {
    SYSTEM: ['Cấp hệ thống', 'info'],
    TENANT: ['Cấp trung tâm', 'info'],
    CURRICULUM: ['Khung chương trình', 'warning'],
    COURSE: ['Môn học', 'success'],
    CLASS: ['Lớp môn học', 'neutral'],
  },
  liInheritanceMode: {
    INHERIT: ['Kế thừa cấp trên', 'info'],
    CUSTOM: ['Cấu hình riêng', 'warning'],
    DISABLED: ['Đã tắt', 'muted'],
  },
  liEvidenceSource: {
    LESSON_QUIZ: ['Quiz trong bài học', 'info'],
    VIDEO_QUIZ: ['Video tương tác', 'info'],
    INTERACTIVE_VIDEO: ['Video tương tác', 'info'],
    EXAM: ['Bài kiểm tra', 'warning'],
    ASSIGNMENT: ['Bài tập', 'neutral'],
    DIAGNOSTIC: ['Kiểm tra đầu vào', 'info'],
    ADAPTIVE_PRACTICE: ['Luyện tập thích ứng', 'info'],
    PRACTICE: ['Luyện tập', 'neutral'],
  },
  liPracticeSessionKind: {
    DIAGNOSTIC: ['Kiểm tra đầu vào', 'info'],
    PRACTICE: ['Luyện tập cá nhân hóa', 'accent'],
  },
  liPracticeSessionStatus: {
    IN_PROGRESS: ['Đang thực hiện', 'info'],
    COMPLETED: ['Đã hoàn thành', 'success'],
    ABANDONED: ['Đã dừng', 'muted'],
  },
  liOutboxStatus: {
    PENDING: ['Chờ xử lý', 'warning'],
    LEASED: ['Đang xử lý', 'info'],
    PROCESSING: ['Đang xử lý', 'info'],
    COMPLETED: ['Hoàn thành', 'success'],
    DONE: ['Hoàn thành', 'success'],
    RETRY_WAIT: ['Chờ thử lại', 'warning'],
    FAILED: ['Thử lại', 'warning'],
    DEAD_LETTER: ['Lỗi ngừng thử', 'danger'],
  },
  liProviderCode: {
    BKT: ['Bayesian KT (BKT)', 'info'],
    EVIDENCE: ['Tổng hợp minh chứng', 'neutral'],
    DKT: ['Deep KT (AI Service)', 'warning'],
    EXTERNAL: ['Mô hình mở rộng', 'neutral'],
  },
  liMetricType: {
    MASTERY_PROBABILITY: ['Xác suất thành thạo', 'info'],
    OBSERVED_SCORE: ['Điểm quan sát thực tế', 'success'],
    PREDICTED_CORRECTNESS: ['Xác suất trả lời đúng kế tiếp', 'warning'],
    RUBRIC_LEVEL: ['Mức tiêu chí đánh giá', 'neutral'],
  },
  liPredictionStatus: {
    NO_EVIDENCE: ['Chưa có minh chứng', 'muted'],
    PRELIMINARY: ['Ước lượng sơ bộ', 'warning'],
    CONFIDENT: ['Đủ minh chứng', 'success'],
  },
  liDataStatus: {
    NO_EVIDENCE: ['Chưa có minh chứng', 'muted'],
    INSUFFICIENT_EVIDENCE: ['Chưa đủ minh chứng', 'warning'],
    EVALUATED: ['Đã có kết quả đánh giá', 'success'],
    PENDING: ['Đang chờ xử lý', 'info'],
    STALE: ['Dữ liệu cần cập nhật', 'warning'],
  },
  liComputationStatus: {
    UP_TO_DATE: ['Đã đồng bộ', 'success'],
    PENDING: ['Đang chờ xử lý', 'info'],
    STALE: ['Cần tính lại', 'warning'],
  },
  liCalibrationStatus: {
    DIRECT_OBSERVATION: ['Tỷ lệ điểm thực tế', 'success'],
    CALIBRATED: ['Đã hiệu chuẩn xác suất', 'success'],
    UNCALIBRATED_PRIOR: ['Tham số khởi tạo (chưa hiệu chuẩn thực nghiệm)', 'warning'],
  },
  liPolicyEligibility: {
    ELIGIBLE: ['Hợp lệ', 'success'],
    EXCLUDED_UNGRADED: ['Chờ chấm điểm', 'info'],
    EXCLUDED_SKIPPED: ['Bỏ trống', 'muted'],
    EXCLUDED_UNMAPPED: ['Chưa gắn kiến thức', 'warning'],
    EXCLUDED_REVEALED: ['Đã xem đáp án', 'warning'],
    EXCLUDED_HINT: ['Có dùng gợi ý', 'warning'],
    EXCLUDED_RETRY: ['Lượt làm lại', 'neutral'],
    EXCLUDED_SOURCE: ['Nguồn ngoài phạm vi', 'muted'],
  },
  liGradingStatus: {
    GRADED: ['Đã chấm', 'success'],
    UNGRADED: ['Chờ chấm', 'info'],
    SKIPPED: ['Bỏ qua', 'muted'],
  },
  liMasteryLevel: {
    INSUFFICIENT_DATA: ['Chưa đủ dữ liệu', 'muted'],
    NOT_MASTERED: ['Chưa thành thạo', 'danger'],
    DEVELOPING: ['Đang phát triển', 'warning'],
    BASIC: ['Đạt cơ bản', 'info'],
    PROFICIENT: ['Thành thạo', 'success'],
    ADVANCED: ['Thành thạo cao', 'success'],
  },
  liModelApprovalStatus: {
    DRAFT: ['Bản nháp', 'neutral'],
    RESEARCH: ['Nghiên cứu', 'warning'],
    APPROVED: ['Đã phê duyệt', 'success'],
    DEPRECATED: ['Ngừng dùng mới', 'warning'],
    ARCHIVED: ['Đã lưu trữ', 'muted'],
  },
  liLicenseScope: {
    INTERNAL_PROPRIETARY: ['Nội bộ LMS+', 'success'],
    RESEARCH_NON_COMMERCIAL: ['Nghiên cứu phi thương mại', 'warning'],
    COMMERCIAL_APPROVED: ['Đạt chuẩn thương mại', 'success'],
  },
};
const RAW_KEYCODE_RE = /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/;
const safeFallbackLabel = (value: string | null | undefined) => {
  if (!value) return '—';
  return RAW_KEYCODE_RE.test(value) ? 'Đang cập nhật' : value;
};

export const label = (kind: keyof typeof LABELS | string, value: string | null | undefined) =>
  (value && LABELS[kind]?.[value]?.[0]) || safeFallbackLabel(value);

export const Badge: React.FC<{ kind: string; value: string | null | undefined; children?: React.ReactNode }> = ({ kind, value, children }) => {
  const entry = value ? LABELS[kind]?.[value] : undefined;
  return <span className={`t-badge t-badge--${entry ? entry[1] : 'neutral'}`}>{children ?? (entry ? entry[0] : safeFallbackLabel(value))}</span>;
};

export const Tone: React.FC<{ tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'accent' | 'muted'; children: React.ReactNode }> = ({ tone, children }) => (
  <span className={`t-badge t-badge--${tone}`}>{children}</span>
);

export const Field: React.FC<{ label: string; hint?: string; error?: string; required?: boolean; children: React.ReactNode; wide?: boolean; asDiv?: boolean }> = ({
  label: text,
  hint,
  error,
  required,
  children,
  wide,
  asDiv,
}) => {
  const Tag = asDiv ? 'div' : 'label';
  return (
    <Tag className={`t-field${wide ? ' t-field--wide' : ''}`}>
      <span className="t-field__label">
        {text}
        {required && <span aria-hidden="true" className="t-field__label-red"> *</span>}
      </span>
      {children}
      {hint && !error && <span className="t-field__hint">{hint}</span>}
      {error && <span className="t-field__error" role="alert">{error}</span>}
    </Tag>
  );
};

export const Tabs: React.FC<{
  tabs: Array<{ id: string; label: string; badge?: React.ReactNode }>;
  active: string;
  onChange: (id: string) => void;
  orientation?: 'horizontal' | 'vertical';
}> = ({ tabs, active, onChange, orientation = 'horizontal' }) => (
  <div
    className={orientation === 'vertical' ? 't-tabs t-tabs--vertical' : 't-tabs'}
    role="tablist"
    aria-orientation={orientation}
  >
    {tabs.map((t) => (
      <button key={t.id} type="button" role="tab" aria-selected={active === t.id} className="t-tab" onClick={() => onChange(t.id)}>
        <span className="t-tab__label">{t.label}</span>
        {t.badge !== undefined && t.badge !== null && <span className="t-tab__badge tabular-nums">{t.badge}</span>}
      </button>
    ))}
  </div>
);

function buildPaginationItems(page: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const items: Array<number | 'ellipsis'> = [];
  if (page <= 2) {
    items.push(1, 2, 'ellipsis', totalPages);
  } else if (page >= totalPages - 1) {
    items.push(1, 'ellipsis', totalPages - 1, totalPages);
  } else {
    items.push(1, 'ellipsis', page - 1, page, page + 1, 'ellipsis', totalPages);
  }
  return items;
}

export const Pagination: React.FC<{
  page: number;
  pageSize: number;
  total: number;
  onChange: (p: number) => void;
  itemLabel?: string;
  pageSizeOptions?: number[];
  onPageSizeChange?: (nextSize: number) => void;
  alwaysShow?: boolean;
}> = ({
  page,
  pageSize,
  total,
  onChange,
  pageSizeOptions = [12, 24, 50, 100],
  onPageSizeChange,
  alwaysShow = false,
}) => {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0 || (!alwaysShow && !onPageSizeChange && total <= pageSize)) return null;

  const pageItems = buildPaginationItems(page, pages);
  const normalizedSizes = Array.from(new Set([...pageSizeOptions, pageSize])).sort((a, b) => a - b);
  const sizeOpts = normalizedSizes.map((n) => ({ value: String(n), label: `${n} / trang` }));

  return (
    <nav className="t-pagination" aria-label="Phân trang">
      <div className="t-pagination__left">
        {onPageSizeChange && (
          <>
            <span className="t-pagination__size-label">Số dòng:</span>
            <div className="t-pagination__size-select">
              <SearchableSelect
                value={String(pageSize)}
                onChange={(val) => {
                  const n = Number(val);
                  if (!Number.isNaN(n) && n > 0 && n !== pageSize) onPageSizeChange(n);
                }}
                options={sizeOpts}
                searchable={false}
                ariaLabel="Số dòng mỗi trang"
              />
            </div>
          </>
        )}
      </div>

      <div className="t-pagination__controls">
        <button
          type="button"
          className="t-pagination__btn t-pagination__btn--icon"
          onClick={() => onChange(1)}
          disabled={page <= 1}
          aria-label="Trang đầu"
          title="Trang đầu"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m11 17-5-5 5-5" />
            <path d="m18 17-5-5 5-5" />
          </svg>
        </button>
        <button
          type="button"
          className="t-pagination__btn t-pagination__btn--icon"
          onClick={() => onChange(page - 1)}
          disabled={page <= 1}
          aria-label="Trang trước"
          title="Trang trước"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        {pageItems.map((it, idx) =>
          it === 'ellipsis' ? (
            <span key={`el-${idx}`} className="t-pagination__ellipsis" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={it}
              type="button"
              className={`t-pagination__btn t-pagination__btn--num tabular-nums${it === page ? ' is-active' : ''}`}
              aria-current={it === page ? 'page' : undefined}
              onClick={() => it !== page && onChange(it)}
            >
              {it}
            </button>
          )
        )}

        <button
          type="button"
          className="t-pagination__btn t-pagination__btn--icon"
          onClick={() => onChange(page + 1)}
          disabled={page >= pages}
          aria-label="Trang sau"
          title="Trang sau"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
        <button
          type="button"
          className="t-pagination__btn t-pagination__btn--icon"
          onClick={() => onChange(pages)}
          disabled={page >= pages}
          aria-label="Trang cuối"
          title="Trang cuối"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m13 17 5-5-5-5" />
            <path d="m6 17 5-5-5-5" />
          </svg>
        </button>
      </div>
    </nav>
  );
};

let openModalCount = 0;

function lockBodyScroll() {
  openModalCount += 1;
  if (openModalCount === 1) {
    document.documentElement.classList.add('t-modal-open');
    document.body.classList.add('t-modal-open');
  }
}

function unlockBodyScroll() {
  openModalCount = Math.max(0, openModalCount - 1);
  if (openModalCount === 0) {
    document.documentElement.classList.remove('t-modal-open');
    document.body.classList.remove('t-modal-open');
  }
}

export const Modal: React.FC<{
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
}> = ({ title, onClose, children, footer, width = 640 }) => {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    lockBodyScroll();
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>(
      '[autofocus], input:not([type="hidden"]), textarea, select, button:not(.t-modal__close)'
    );
    if (first && (!ref.current?.contains(document.activeElement) || document.activeElement === ref.current)) {
      first.focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('keydown', onKey);
      prev?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <div className="t-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="t-modal" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }} ref={ref}>
        <div className="t-modal__head">
          <h2>{title}</h2>
          <button type="button" className="t-icon-btn t-modal__close t-icon-action--danger" aria-label="Đóng" onClick={onClose}>
            <IconX size={18} />
          </button>
        </div>
        <div className="t-modal__body">{children}</div>
        {footer && <div className="t-modal__foot">{footer}</div>}
      </div>
    </div>
  );
};

/** Hộp xác nhận; có thể yêu cầu nhập lý do. */
export const ConfirmDialog: React.FC<{
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  reasonLabel?: string;
  reasonRequired?: boolean;
  onConfirm: (reason: string) => Promise<void> | void;
  onCancel: () => void;
}> = ({ title, message, confirmLabel = 'Xác nhận', danger, reasonLabel, reasonRequired, onConfirm, onCancel }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (reasonRequired && !reason.trim()) {
      setError('Vui lòng nhập lý do.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      title={title}
      onClose={onCancel}
      width={480}
      footer={
        <>
          <Btn variant="secondary" onClick={onCancel} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant={danger ? 'danger' : 'primary'} onClick={submit} loading={busy}>
            {confirmLabel}
          </Btn>
        </>
      }
    >
      <div className="t-confirm-text">{message}</div>
      {reasonLabel && (
        <Field label={reasonLabel} required={reasonRequired}>
          <textarea className="t-input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </Field>
      )}
      {error && <p className="t-field__error" role="alert">{error}</p>}
    </Modal>
  );
};

export const SearchInput: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label?: string;
  className?: string;
  style?: React.CSSProperties;
  autoFocus?: boolean;
}> = ({ value, onChange, placeholder, label: aria, className = '', style, autoFocus }) => (
  <div className={`t-search-wrap${className ? ` ${className}` : ''}`} style={style}>
    <input
      type="search"
      className="t-input t-input--search"
      value={value}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={aria || placeholder}
    />
    <span className="t-search-wrap__icon" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
    </span>
  </div>
);

/** Giá trị trì hoãn (debounce) để không gọi API liên tục khi gõ. */
export function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export const ProgressMeter: React.FC<{ value: number; total?: number; label?: string }> = ({ value, total, label: text }) => {
  const pct = total ? Math.round((value / Math.max(1, total)) * 100) : Math.round(value);
  return (
    <div className="t-meter" title={text}>
      <div className="t-meter__bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={text}>
        <span style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
      </div>
      <span className="tabular-nums">{total !== undefined ? `${value}/${total}` : `${pct}%`}</span>
    </div>
  );
};

// ------------------------------------------------------------------ SmartImage & ImageUrlInput

export interface SmartImageProps {
  src?: string | null;
  extraCandidates?: string[];
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
  fallback?: React.ReactNode;
  onResolvedUrl?: (resolvedUrl: string) => void;
  onLoadStatusChange?: (status: 'idle' | 'loaded' | 'error') => void;
}

/**
 * Hiển thị hình ảnh an toàn từ link bất kỳ (tự bóc link Bing/Google/Drive/Dropbox,
 * gửi `referrerPolicy="no-referrer"` chống chặn hotlink và tự chuyển sang nguồn dự phòng hoặc fallback sạch khi lỗi).
 */
export const SmartImage: React.FC<SmartImageProps> = ({
  src,
  extraCandidates,
  alt = '',
  className,
  style,
  fallback = null,
  onResolvedUrl,
  onLoadStatusChange,
}) => {
  const candidates = useMemo(() => {
    const base = extractImageUrlCandidates(src);
    if (!extraCandidates || extraCandidates.length === 0) return base;
    const merged = [...base];
    for (const c of extraCandidates) {
      if (c && !merged.includes(c)) merged.push(c);
    }
    return merged;
  }, [src, extraCandidates]);

  const candidatesKey = candidates.join('\n');
  const [runtime, setRuntime] = useState<{ key: string; idx: number; failed: boolean }>({
    key: candidatesKey,
    idx: 0,
    failed: false,
  });

  const effective =
    runtime.key === candidatesKey ? runtime : { key: candidatesKey, idx: 0, failed: false };

  if (candidates.length === 0 || effective.failed) {
    return <>{fallback}</>;
  }

  const activeUrl = candidates[effective.idx] || candidates[0];

  return (
    <img
      src={activeUrl}
      alt={alt}
      className={className}
      style={style}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={() => {
        onLoadStatusChange?.('loaded');
        if (activeUrl && src && activeUrl !== src.trim()) {
          onResolvedUrl?.(activeUrl);
        }
      }}
      onError={() => {
        if (effective.idx + 1 < candidates.length) {
          setRuntime({ key: candidatesKey, idx: effective.idx + 1, failed: false });
        } else {
          setRuntime({ key: candidatesKey, idx: effective.idx, failed: true });
          onLoadStatusChange?.('error');
        }
      }}
    />
  );
};

/** Nén & thu gọn ảnh chọn từ máy sang Data URL an toàn (tối đa 1280×800) để hiển thị tức thì. */
async function fileToOptimizedImageDataUrl(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
    throw new Error('Chỉ hỗ trợ tệp hình ảnh PNG, JPEG, WebP hoặc GIF.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Ảnh quá lớn (tối đa 8 MB). Vui lòng chọn ảnh nhẹ hơn.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được tệp hình ảnh.'));
    reader.readAsDataURL(file);
  });

  // Giữ nguyên ảnh GIF động hoặc ảnh nhỏ dưới 140 KB
  if ((file.type === 'image/gif' && file.size <= 700 * 1024) || rawDataUrl.length <= 180_000) {
    if (!isSafeImageDataUrl(rawDataUrl)) {
      throw new Error('Định dạng dữ liệu ảnh không hợp lệ.');
    }
    return rawDataUrl;
  }

  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 1280;
      const maxH = 800;
      let w = img.naturalWidth || maxW;
      let h = img.naturalHeight || maxH;
      const scale = Math.min(1, maxW / w, maxH / h);
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Trình duyệt không hỗ trợ xử lý ảnh.'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const out = canvas.toDataURL('image/jpeg', 0.84);
      if (out.length > 1_450_000) {
        const smaller = canvas.toDataURL('image/jpeg', 0.68);
        resolve(smaller);
      } else {
        resolve(out);
      }
    };
    img.onerror = () => reject(new Error('Tệp hình ảnh bị hỏng hoặc không đọc được.'));
    img.src = rawDataUrl;
  });
}

function shouldImmediateUnwrap(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (s.startsWith('<img') || s.startsWith('![')) return true;
  return /(?:bing\.com\/images\/|google\.[a-z.]+\/(?:imgres|url)|drive\.google\.com\/|dropbox\.com\/|github\.com\/[^/]+\/[^/]+\/blob\/|imgur\.com\/[A-Za-z0-9]+$)/i.test(
    s
  );
}

export interface ImageUrlInputProps {
  value: string;
  onChange: (nextUrl: string) => void;
  disabled?: boolean;
  placeholder?: string;
  variant?: 'cover' | 'content';
  allowFileUpload?: boolean;
  ariaLabel?: string;
}

/**
 * Ô nhập đường dẫn ảnh thông minh kèm xem trước trực tiếp:
 *  - Tự bóc link ảnh gốc khi dán từ Bing Images, Google Images, Google Drive, Dropbox, GitHub, Imgur, `<img src>`.
 *  - Tự chuyển sang link dự phòng (như CDN ảnh gốc của Bing) nếu nguồn chính chặn nhúng ngoài.
 *  - Hỗ trợ chọn ảnh trực tiếp từ máy tính.
 */
export const ImageUrlInput: React.FC<ImageUrlInputProps> = ({
  value,
  onChange,
  disabled = false,
  placeholder = 'Dán đường dẫn ảnh (https://..., Google/Bing Images, Drive) hoặc chọn ảnh từ máy',
  variant = 'cover',
  allowFileUpload = true,
  ariaLabel,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [extraCandidates, setExtraCandidates] = useState<string[]>([]);
  const [unwrappedNotice, setUnwrappedNotice] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<'idle' | 'loaded' | 'error'>('idle');

  const isData = value.startsWith('data:image/');

  const applyRawInput = (raw: string, forceNormalize: boolean) => {
    setFileError(null);
    const trimmed = raw.trim();
    if (!trimmed) {
      setExtraCandidates([]);
      setUnwrappedNotice(null);
      setLoadState('idle');
      onChange('');
      return;
    }

    if (forceNormalize || shouldImmediateUnwrap(trimmed)) {
      const res = normalizeImageUrl(trimmed, { upgradeHttp: true });
      if (res.ok) {
        setExtraCandidates(res.candidates.slice(1));
        if (res.unwrapped && res.url !== trimmed) {
          setUnwrappedNotice('Đã tự động trích xuất đường dẫn ảnh trực tiếp từ liên kết bạn dán.');
        } else {
          setUnwrappedNotice(null);
        }
        setLoadState('idle');
        onChange(res.url);
        return;
      }
    }

    setExtraCandidates([]);
    setUnwrappedNotice(null);
    setLoadState('idle');
    onChange(raw);
  };

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileError(null);
    setUnwrappedNotice(null);
    try {
      const dataUrl = await fileToOptimizedImageDataUrl(file);
      setExtraCandidates([]);
      setLoadState('loaded');
      onChange(dataUrl);
    } catch (err) {
      setFileError(errMsg(err));
    }
  };

  return (
    <div className="t-img-picker">
      <div className="t-img-picker__row">
        <input
          className="t-input"
          value={isData ? 'Ảnh đã tải lên từ máy tính' : value}
          readOnly={isData}
          disabled={disabled}
          aria-label={ariaLabel}
          placeholder={placeholder}
          onChange={(e) => {
            if (!isData) applyRawInput(e.target.value, false);
          }}
          onBlur={() => {
            if (!isData && value.trim()) applyRawInput(value, true);
          }}
        />
        {allowFileUpload && !disabled && (
          <Btn onClick={() => fileRef.current?.click()}>
            Chọn ảnh từ máy
          </Btn>
        )}
        {value && !disabled && (
          <Btn
            variant="ghost"
            onClick={() => {
              setExtraCandidates([]);
              setUnwrappedNotice(null);
              setFileError(null);
              setLoadState('idle');
              onChange('');
            }}
          >
            Xóa ảnh
          </Btn>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          disabled={disabled}
          onChange={handlePickFile}
        />
      </div>

      {unwrappedNotice && <span className="t-img-picker__note">{unwrappedNotice}</span>}
      {fileError && (
        <span className="t-field__error" role="alert">
          {fileError}
        </span>
      )}

      {value.trim() && (
        <div className={`t-img-preview${variant === 'content' ? ' t-img-preview--content' : ''}`}>
          <SmartImage
            src={value}
            extraCandidates={extraCandidates}
            alt="Xem trước hình ảnh"
            onLoadStatusChange={setLoadState}
            onResolvedUrl={(resolved) => {
              if (!disabled && resolved && resolved !== value) {
                onChange(resolved);
              }
            }}
            fallback={
              <div className="t-img-preview__broken" role="alert">
                Không tải được hình ảnh từ đường dẫn này ({loadState === 'error' ? 'nguồn không phải tệp ảnh hoặc chặn truy cập' : 'đường dẫn không hợp lệ'}). Hãy nhấp chuột phải vào ảnh chọn &ldquo;Sao chép địa chỉ hình ảnh&rdquo; hoặc bấm &ldquo;Chọn ảnh từ máy&rdquo;.
              </div>
            }
          />
        </div>
      )}
    </div>
  );
};

/** Chỉ cho phép liên kết http/https hoặc đường dẫn nội bộ an toàn (chặn javascript:/data: XSS). */
export function safeHref(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export const ThemeSwitcher: React.FC<{
  theme: ThemeMode;
  onChange: (next: ThemeMode) => void;
}> = ({ theme, onChange }) => {
  const options: Array<{ id: ThemeMode; label: string; icon: React.ReactNode }> = [
    { id: 'airbnb-light', label: 'Azure Light', icon: <IconSun size={14} /> },
    { id: 'cinema-dark', label: 'Cinema Dark', icon: <IconMoon size={14} /> },
    { id: 'babu-academy', label: 'Babu Teal', icon: <IconGraduation size={14} /> },
  ];

  return (
    <div
      role="group"
      aria-label="Chế độ giao diện"
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        maxWidth: '100%',
        gap: '4px',
        padding: '4px',
        backgroundColor: 'var(--bg-surface-subtle)',
        border: '1px solid var(--border-strong)',
        borderRadius: 'var(--radius-lg)',
      }}
    >
      {options.map((opt) => {
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            style={{
              flex: '1 1 auto',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              minHeight: '34px',
              padding: '0 10px',
              borderRadius: 'var(--radius-md)',
              border: active ? '1px solid var(--border-strong)' : '1px solid transparent',
              backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontFamily: 'var(--font-sans)',
              fontSize: '12px',
              fontWeight: 600,
              whiteSpace: 'nowrap',
              cursor: 'pointer',
              boxShadow: active ? 'var(--shadow-card)' : 'none',
              transition: 'background-color 150ms var(--ease-standard), color 150ms var(--ease-standard)',
            }}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
};
