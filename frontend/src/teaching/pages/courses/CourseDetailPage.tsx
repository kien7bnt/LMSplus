import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import { ApiHttpError } from '../../../api/elearningClient';
import { CourseStatus, masterApi, teachingApi } from '../../api';
import {
  Btn,
  ConfirmDialog,
  ErrorState,
  Loading,
  PageHeader,
  errMsg,
  fmtDate,
  fmtMoney,
  label,
  useAsync,
  useToast,
} from '../../ui';
import {
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconPencil,
  IconPlus,
  IconTrash,
} from '../../components/Icons';
import { BanksPage } from '../banks/BanksPage';
import { CourseWikiPanel } from '../shared/WikiPanel';
import { CourseClassesTab } from './tab/CourseClassesTab';
import { CourseFormModal } from './CourseFormModal';
import { CourseInfoSubTab, CourseInfoTab } from './tab/CourseInfoTab';
import { CourseOutlineTab } from './tab/CourseOutlineTab';
import { CourseVersionsTab } from './tab/CourseVersionsTab';

type Section = 'info' | 'content' | 'banks' | 'exam-bank' | 'versions' | 'wiki' | 'classes';

const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: 'info', label: 'Thông tin môn học' },
  { id: 'classes', label: 'Lớp môn học sử dụng' },
  { id: 'versions', label: 'Phiên bản & Ban hành' },
  { id: 'content', label: 'Đề cương' },
  { id: 'banks', label: 'Ngân hàng học liệu' },
  { id: 'exam-bank', label: 'Kho Đề thi' },
  { id: 'wiki', label: 'Wiki thuật ngữ' },
];

function resolveSection(raw: string | null, scope?: string | null): Section {
  if (raw === 'framework' || raw === 'training') return 'info';
  if (raw === 'content') return 'content';
  if (raw === 'exam-bank' || raw === 'exam_bank' || (raw === 'banks' && scope === 'EXAM_BANK')) return 'exam-bank';
  if (raw === 'banks' || raw === 'syllabus' || raw === 'resources') return 'banks';
  if (raw === 'versions') return 'versions';
  if (raw === 'wiki') return 'wiki';
  if (raw === 'classes') return 'classes';
  return 'info';
}

function resolveInfoSubTab(raw: string | null): CourseInfoSubTab {
  if (raw === 'schedule_fee' || raw === 'ownership' || raw === 'prereq' || raw === 'clo' || raw === 'assessment' || raw === 'learning_intelligence') return raw;
  return 'general';
}

const COURSE_INFO_SUB_LABELS: Record<CourseInfoSubTab, string> = {
  general: 'Thông tin môn học',
  schedule_fee: 'Thời lượng, phòng học, học phí',
  ownership: 'Đơn vị chủ quản & Phân quyền',
  prereq: 'Môn tiên quyết',
  clo: 'Chuẩn đầu ra',
  assessment: 'Đánh giá & Điều kiện',
  learning_intelligence: 'Học tập thông minh',
};

const COURSE_BANK_TAB_LABELS: Record<string, string> = {
  questions: 'Ngân hàng câu hỏi',
  assignments: 'Ngân hàng bài tập',
  exam_templates: 'Ngân hàng bài kiểm tra',
  resources: 'Ngân hàng tài liệu',
  assets: 'Kho dùng chung & Độc lập',
};

const COURSE_EXAM_BANK_TAB_LABELS: Record<string, string> = {
  questions: 'Câu hỏi Khảo thí',
  blueprints: 'Ma trận Đề thi',
  paper_sets: 'Bộ đề gốc & Mã đề',
  exam_templates: 'Ngân hàng bài kiểm tra',
  assignments: 'Bài tập đánh giá',
};

function formatUnofficialCoursePublishError(ex: unknown): string {
  if (ex instanceof ApiHttpError && ex.code === 'COURSE_HAS_UNOFFICIAL_ASSETS') {
    const items = Array.isArray(ex.detail?.unofficial_assets)
      ? (ex.detail.unofficial_assets as Array<{ kind?: string; title?: string; workflow_status?: string }>)
      : [];
    if (items.length > 0) {
      const sample = items.slice(0, 4).map((x) => `${x.title || x.kind} (${x.workflow_status || 'DRAFT'})`).join(', ');
      return `${ex.message} Học liệu chưa chính thức: ${sample}${items.length > 4 ? ` và ${items.length - 4} mục khác` : ''}.`;
    }
  }
  return errMsg(ex);
}

// ------------------------------------------------------------------ Status dropdown (header quick switcher)

const COURSE_STATUS_MENU: Array<{
  value: CourseStatus;
  label: string;
  desc: string;
  tone: 'warning' | 'success' | 'danger' | 'muted';
}> = [
    { value: 'DRAFT', label: 'Bản nháp', desc: 'Chưa công bố cho học viên', tone: 'warning' },
    { value: 'PUBLISHED', label: 'Đã xuất bản', desc: 'Hiển thị với học viên các lớp sử dụng', tone: 'success' },
    { value: 'INACTIVE', label: 'Ngừng hoạt động', desc: 'Tạm ngừng, không liên kết lớp mới', tone: 'danger' },
    { value: 'ARCHIVED', label: 'Đã lưu trữ', desc: 'Ẩn khỏi danh sách mặc định, giữ dữ liệu', tone: 'muted' },
  ];

const CourseStatusDropdown: React.FC<{
  status: CourseStatus;
  disabled?: boolean;
  onSelect: (next: CourseStatus) => void;
}> = ({ status, disabled, onSelect }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const current = COURSE_STATUS_MENU.find((o) => o.value === status) || COURSE_STATUS_MENU[0];

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="t-status-menu" ref={wrapRef}>
      <button
        type="button"
        className={`t-btn t-status-trigger t-status-trigger--${current.tone}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        title={disabled ? 'Môn học đang chờ phê duyệt ban hành — tạm khóa đổi trạng thái' : 'Điều chỉnh trạng thái môn học'}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`t-status-dot t-status-dot--${current.tone}`} aria-hidden="true" />
        <span>{current.label}</span>
        <IconChevronDown size={14} className={open ? 't-status-chevron is-open' : 't-status-chevron'} />
      </button>
      {open && (
        <div className="t-status-menu__panel" role="menu" aria-label="Chọn trạng thái môn học">
          <div className="t-status-menu__heading">Điều chỉnh trạng thái</div>
          {COURSE_STATUS_MENU.map((opt) => {
            const active = opt.value === status;
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`t-status-menu__item${active ? ' is-active' : ''}`}
                onClick={() => {
                  setOpen(false);
                  if (!active) onSelect(opt.value);
                }}
              >
                <span className={`t-status-dot t-status-dot--${opt.tone}`} aria-hidden="true" />
                <span className="t-status-menu__text">
                  <strong>{opt.label}</strong>
                  <span>{opt.desc}</span>
                </span>
                {active && (
                  <span className="t-status-menu__check" aria-hidden="true">
                    <IconCheck size={15} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ------------------------------------------------------------------ Page Shell

export const CourseDetailPage: React.FC = () => {
  const { courseId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const section = resolveSection(params.get('section'), params.get('scope'));
  const infoSubTab = resolveInfoSubTab(params.get('sub'));
  const bankSubTab = params.get('tab') || 'questions';
  const navigate = useNavigate();
  const toast = useToast();

  const { data, setData, error, loading, reload } = useAsync(() => teachingApi.course(courseId), [courseId]);
  const profileReq = useAsync(() => masterApi.getCourseTrainingProfile(courseId), [courseId]);
  const me = useAsync(() => teachingApi.me(), []);

  useBreadcrumbTrail(
    (() => {
      if (!data) return [];
      const base = [{ label: data.code, to: `/teaching/courses/${courseId}` }];
      if (section === 'info') {
        if (infoSubTab === 'general') return [...base, { label: 'Thông tin môn học' }];
        return [
          ...base,
          { label: 'Thông tin môn học', to: `/teaching/courses/${courseId}?section=info` },
          { label: COURSE_INFO_SUB_LABELS[infoSubTab] },
        ];
      }
      if (section === 'banks') {
        return [
          ...base,
          { label: 'Ngân hàng học liệu', to: `/teaching/courses/${courseId}?section=banks` },
          { label: COURSE_BANK_TAB_LABELS[bankSubTab] || 'Ngân hàng câu hỏi' },
        ];
      }
      if (section === 'exam-bank') {
        return [
          ...base,
          { label: 'Kho Đề thi', to: `/teaching/courses/${courseId}?section=exam-bank` },
          { label: COURSE_EXAM_BANK_TAB_LABELS[bankSubTab] || 'Câu hỏi Khảo thí' },
        ];
      }
      return [...base, { label: SECTIONS.find((s) => s.id === section)?.label || 'Thông tin môn học' }];
    })()
  );

  const [editOpen, setEditOpen] = useState(false);
  const [statusConfirm, setStatusConfirm] = useState<CourseStatus | null>(null);
  const [dupOpen, setDupOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [openingVersion, setOpeningVersion] = useState(false);

  const reloadAll = () => {
    reload();
    profileReq.reload();
  };

  if (loading && !data) return <Loading rows={5} />;
  if (error) return <ErrorState error={error} onRetry={reloadAll} />;
  if (!data) return null;

  const c = data;
  const canManage = c.capabilities.can_manage;
  const canDeletePerm = c.capabilities.can_delete ?? canManage;
  const lifecycleStatus = profileReq.data?.course.lifecycle_status || c.lifecycle_status || 'DRAFT';
  const versionCode = profileReq.data?.course.version_code || c.version_code || 'v2026.1';
  const isDraftEditable = canManage && lifecycleStatus === 'DRAFT';
  const canDeleteCourse = canDeletePerm && c.classes.length === 0;

  const topicsCount = Array.isArray(c.topics) ? c.topics.length : 0;
  const profileCourse = profileReq.data?.course;
  const theoryPeriods = profileCourse?.theory_periods ?? 15;
  const practicePeriods = profileCourse?.practice_periods ?? 15;
  const selfStudyPeriods = profileCourse?.self_study_periods ?? 15;
  const minsPerPeriod = profileCourse?.minutes_per_period || 45;
  const totalClassPeriods = Number(theoryPeriods || 0) + Number(practicePeriods || 0);
  const totalHours = Math.round(((totalClassPeriods * Number(minsPerPeriod || 45)) / 60) * 10) / 10;
  const tuitionFee = profileCourse?.reference_tuition_fee || 0;

  const openNewDraftVersion = async () => {
    setOpeningVersion(true);
    try {
      const r = await masterApi.transitionCourseLifecycle(c.id, { action: 'START_NEW_VERSION' });
      toast({
        tone: 'success',
        title: 'Đã mở phiên bản biên soạn mới',
        detail: `Mã phiên bản mới: ${r.version_code}`,
      });
      reloadAll();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể mở phiên bản mới', detail: errMsg(ex) });
    } finally {
      setOpeningVersion(false);
    }
  };

  const STATUS_TEXT: Record<CourseStatus, string> = {
    PUBLISHED: 'Khóa học sẽ hiển thị với học viên của các lớp đang sử dụng (chỉ những bài học đã xuất bản).',
    DRAFT: 'Học viên sẽ không còn thấy nội dung khóa học cho tới khi xuất bản lại.',
    INACTIVE: 'Khóa học ngừng hoạt động: học viên không truy cập được và không thể liên kết với lớp mới.',
    ARCHIVED: 'Khóa học được lưu trữ, ẩn khỏi danh sách mặc định. Dữ liệu được giữ nguyên.',
  };

  return (
    <div className="t-page t-course-detail-page">
      <div className="t-course-hero">
        <PageHeader
          title={c.title}
          subtitle={
            <span className="t-course-hero__meta">
              <span className="t-code-plain tabular-nums">{c.code}</span>
              {c.department_name && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{c.department_name}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Cập nhật {fmtDate(c.updated_at)}</span>
            </span>
          }
          actions={
            <>
              {canManage && (
                <CourseStatusDropdown
                  status={c.status}
                  disabled={lifecycleStatus === 'PENDING_APPROVAL'}
                  onSelect={(next) => setStatusConfirm(next)}
                />
              )}
              {canManage && lifecycleStatus === 'PUBLISHED' && (
                <Btn variant="primary" loading={openingVersion} onClick={openNewDraftVersion} icon={<IconPlus size={15} />}>
                  Mở phiên bản biên soạn mới
                </Btn>
              )}
              {isDraftEditable && (
                <Btn variant="primary" icon={<IconPencil size={15} />} onClick={() => setEditOpen(true)}>
                  Sửa thông tin
                </Btn>
              )}
              {c.capabilities.can_duplicate && (
                <Btn variant="secondary" icon={<IconCopy size={15} />} onClick={() => setDupOpen(true)}>
                  Sao chép
                </Btn>
              )}
              {canDeletePerm && (
                <Btn
                  variant="danger"
                  icon={<IconTrash size={15} />}
                  disabled={!canDeleteCourse}
                  onClick={() => setDeleteOpen(true)}
                  title={
                    c.classes.length > 0
                      ? 'Không thể xóa môn học đã đưa vào sử dụng cho lớp học'
                      : 'Xóa môn học'
                  }
                >
                  Xóa môn học
                </Btn>
              )}
            </>
          }
        />

        <nav className="t-sidenav t-course-nav" aria-label="Mục quản lý môn học">
          {SECTIONS.map((s) => (
            <button key={s.id} type="button" aria-current={section === s.id} onClick={() => setParams({ section: s.id })}>
              {s.label}
            </button>
          ))}
        </nav>
      </div>

      {section !== 'banks' && section !== 'exam-bank' && section !== 'wiki' && section !== 'content' && (
      <div className="t-stats t-course-stats">
        <div className="t-stat t-course-stat">
          <span className="t-stat__label">Đề cương môn học</span>
          <div className="t-stat__triple tabular-nums">
            <span className="t-stat__triple-item">
              <strong>{topicsCount}</strong>
              <span>chủ đề</span>
            </span>
            <span className="t-stat__triple-sep" aria-hidden="true">·</span>
            <span className="t-stat__triple-item">
              <strong>{c.chapters_count}</strong>
              <span>chương</span>
            </span>
            <span className="t-stat__triple-sep" aria-hidden="true">·</span>
            <span className="t-stat__triple-item">
              <strong>{c.lessons_count}</strong>
              <span>bài học</span>
            </span>
          </div>
          <span className="t-stat__hint tabular-nums">{c.classes.length} lớp học đang sử dụng</span>
        </div>

        <div className="t-stat t-course-stat">
          <span className="t-stat__label">Trạng thái &amp; Phiên bản</span>
          <strong className="t-stat__value">{label('course', c.status)}</strong>
          <span className="t-stat__hint tabular-nums">
            {label('lifecycleStatus', lifecycleStatus)} ({versionCode})
          </span>
        </div>

        <div className="t-stat t-course-stat">
          <span className="t-stat__label">Số tiết môn học</span>
          <strong className="t-stat__value tabular-nums">{totalClassPeriods} tiết</strong>
          <span className="t-stat__hint tabular-nums">
            {totalHours} giờ ({theoryPeriods} LT · {practicePeriods} TH) + {selfStudyPeriods} tự học
          </span>
        </div>

        <div className="t-stat t-course-stat">
          <span className="t-stat__label">Học phí tham khảo</span>
          <strong className="t-stat__value tabular-nums">{fmtMoney(tuitionFee)}</strong>
          <span className="t-stat__hint">Cộng tự động vào Khung CT</span>
        </div>
      </div>
      )}

      <div className="t-split"> 
        {section === 'info' && (
          <CourseInfoTab
            course={c}
            activeSubTab={infoSubTab}
            onSubTabChange={(next) => setParams({ section: 'info', sub: next })}
            onChanged={reloadAll}
          />
        )}
        {section === 'content' && (
          <CourseOutlineTab
            course={c}
            onChanged={reloadAll}
            setOutline={(o) => setData({ ...c, outline: o })}
          />
        )}
        {section === 'banks' && <BanksPage key={`course-banks-${c.id}`} embeddedCourseId={c.id} lockedScope="TEACHING_BANK" />}
        {section === 'exam-bank' && <BanksPage key={`course-exam-bank-${c.id}`} embeddedCourseId={c.id} lockedScope="EXAM_BANK" />}
        {section === 'wiki' && <CourseWikiPanel courseId={c.id} />}
        {section === 'classes' && <CourseClassesTab course={c} />}
        {section === 'versions' && <CourseVersionsTab course={c} onCourseChanged={reloadAll} />}
      </div>

      {editOpen && me.data && (
        <CourseFormModal
          course={c}
          canPickInstructor={me.data.can_pick_instructor}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            reloadAll();
          }}
        />
      )}
      {statusConfirm && (
        <ConfirmDialog
          title="Đổi trạng thái môn học?"
          message={STATUS_TEXT[statusConfirm]}
          confirmLabel="Xác nhận"
          danger={statusConfirm === 'ARCHIVED' || statusConfirm === 'INACTIVE'}
          onCancel={() => setStatusConfirm(null)}
          onConfirm={async () => {
            try {
              await teachingApi.setCourseStatus(c.id, statusConfirm);
              setStatusConfirm(null);
              toast({ tone: 'success', title: 'Đã cập nhật trạng thái môn học' });
              reloadAll();
            } catch (ex) {
              setStatusConfirm(null);
              toast({ tone: 'error', title: 'Không thể đổi trạng thái môn học', detail: formatUnofficialCoursePublishError(ex) });
            }
          }}
        />
      )}
      {dupOpen && (
        <ConfirmDialog
          title="Sao chép môn học?"
          message="Hệ thống tạo một môn học mới ở trạng thái Bản nháp với toàn bộ chương, bài học (bản nháp) và tài liệu. Lớp đang dùng môn gốc không bị ảnh hưởng."
          confirmLabel="Tạo bản sao"
          onCancel={() => setDupOpen(false)}
          onConfirm={async () => {
            const copy = await teachingApi.duplicateCourse(c.id, {});
            setDupOpen(false);
            toast({ tone: 'success', title: 'Đã tạo bản sao', detail: copy.code });
            navigate(`/teaching/courses/${copy.id}`);
          }}
        />
      )}
      {deleteOpen && (
        <ConfirmDialog
          title="Xác nhận xóa môn học"
          message={`Bạn có chắc muốn xóa môn học "${c.code} — ${c.title}"? Thao tác này không thể hoàn tác.`}
          confirmLabel="Xóa môn học"
          danger
          onCancel={() => setDeleteOpen(false)}
          onConfirm={async () => {
            try {
              await teachingApi.deleteCourse(c.id);
              setDeleteOpen(false);
              toast({ tone: 'success', title: 'Đã xóa môn học', detail: `${c.code} · ${c.title}` });
              navigate('/teaching/courses');
            } catch (ex) {
              setDeleteOpen(false);
              toast({ tone: 'error', title: 'Không thể xóa môn học', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </div>
  );
};
