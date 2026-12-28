import { NavIconKey } from '../teaching/components/Icons';
import { UserRole } from '../types/elearning';

export type NavLayoutMode = 'vertical' | 'horizontal';

export interface NavChildItem {
  id: string;
  to: string;
  label: string;
  keywords?: string[];
  allowedRoles?: UserRole[];
}

export interface NavItemConfig {
  id: string;
  to: string;
  label: string;
  icon: NavIconKey;
  end?: boolean;
  keywords?: string[];
  allowedRoles?: UserRole[];
  requiredPermissions?: string[];
  superAdminOnly?: boolean;
  children?: NavChildItem[];
}

export interface NavGroupConfig {
  id: string;
  title: string;
  allowedRoles?: UserRole[];
  items: NavItemConfig[];
}

export interface SearchableActionItem {
  id: string;
  to: string;
  label: string;
  groupTitle: string;
  icon: NavIconKey;
  keywords: string[];
}

export interface BreadcrumbCrumb {
  label: string;
  to?: string;
}

const TEACHING_ROLES: UserRole[] = [
  'ADMIN',
  'SUPER_ADMIN',
  'ACADEMIC_STAFF',
  'HEAD_OF_UNIT',
  'HEAD_OF_DEPARTMENT',
  'INSTRUCTOR',
  'TEACHING_ASSISTANT',
];
const GOVERNANCE_ROLES: UserRole[] = ['ADMIN', 'SUPER_ADMIN', 'HEAD_OF_UNIT', 'ACADEMIC_STAFF', 'HEAD_OF_DEPARTMENT'];
const LEAVE_REVIEW_ROLES: UserRole[] = ['ADMIN', 'SUPER_ADMIN', 'HEAD_OF_UNIT', 'ACADEMIC_STAFF', 'HEAD_OF_DEPARTMENT', 'INSTRUCTOR'];
const QUOTA_ADMIN_ROLES: UserRole[] = ['ADMIN', 'SUPER_ADMIN', 'ACADEMIC_STAFF'];

/**
 * Cấu hình menu tập trung — 100% đối chiếu trực tiếp với Router và API thật của LMSPLUS.
 * Không tạo menu giả hay liên kết ngoài hệ thống RBAC hiện có.
 */
export const TEACHING_NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'workspace',
    title: 'Làm việc',
    allowedRoles: TEACHING_ROLES,
    items: [
      {
        id: 'teaching-dashboard',
        to: '/teaching',
        label: 'Tổng quan',
        icon: 'dashboard',
        end: true,
        keywords: ['dashboard', 'bang dieu khien', 'thong ke', 'hom nay', 'tong quan'],
      },
      {
        id: 'teaching-schedule',
        to: '/teaching/schedule',
        label: 'Lịch giảng dạy',
        icon: 'schedule',
        keywords: ['lich giang day', 'thoi khoa bieu', 'lich day', 'schedule', 'phong hoc'],
      },
      {
        id: 'teaching-intelligence',
        to: '/teaching/intelligence',
        label: 'Phân tích học tập',
        icon: 'analytics',
        keywords: ['phan tich hoc tap', 'learning intelligence', 'toeic', 'diem yeu', 'diem manh', 'ca nhan hoa'],
      },
    ],
  },
  {
    id: 'training',
    title: 'Đào tạo',
    allowedRoles: TEACHING_ROLES,
    items: [
      {
        id: 'teaching-courses',
        to: '/teaching/courses',
        label: 'Môn học',
        icon: 'courses',
        keywords: ['mon hoc', 'giao trinh', 'de cuong', 'lesson studio', 'courses', 'khoa hoc'],
      },
      {
        id: 'teaching-curricula',
        to: '/teaching/curricula',
        label: 'Khung chương trình',
        icon: 'curricula',
        allowedRoles: GOVERNANCE_ROLES,
        keywords: ['khung chuong trinh', 'hoc phi', 'curricula', 'nien khoa'],
      },
      {
        id: 'teaching-cohorts',
        to: '/teaching/cohorts',
        label: 'Khóa học',
        icon: 'cohorts',
        allowedRoles: GOVERNANCE_ROLES,
        keywords: ['lop khoa hoc', 'khoa hoc', 'cohorts', 'nien khoa', 'tuyen sinh'],
      },
      {
        id: 'teaching-classes',
        to: '/teaching/classes',
        label: 'Lớp môn học',
        icon: 'classes',
        keywords: ['lop mon hoc', 'diem danh', 'hoc vien', 'bai kiem tra', 'bai tap', 'bang diem', 'phong truc tuyen', 'classes'],
      },
      {
        id: 'teaching-banks',
        to: '/teaching/banks',
        label: 'Kho giảng dạy',
        icon: 'banks',
        keywords: ['kho giang day', 'ngan hang hoc lieu', 'tai nguyen', 'bai tap', 'bai kiem tra', 'ma tran kiem tra', 'cau hoi luyen tap', 'banks'],
      },
      {
        id: 'teaching-exam-bank',
        to: '/teaching/exam-bank',
        label: 'Kho khảo thí',
        icon: 'examBank',
        keywords: ['kho khao thi', 'kho de thi', 'de thi', 'khao thi', 'cau hoi thi', 'ma tran de', 'bo de', 'ma de', 'exam bank'],
      },
    ],
  },
  {
    id: 'operations',
    title: 'Vận hành & Tổ chức',
    allowedRoles: TEACHING_ROLES,
    items: [
      {
        id: 'teaching-timetable',
        to: '/teaching/timetable',
        label: 'Xếp thời khóa biểu',
        icon: 'timetable',
        allowedRoles: GOVERNANCE_ROLES,
        keywords: ['xep lich', 'thoi khoa bieu', 'co so', 'phong hoc', 'ngay le', 'timetable'],
      },
      {
        id: 'teaching-hours',
        to: '/teaching/hours',
        label: 'Giờ giảng',
        icon: 'hours',
        keywords: ['gio day', 'gio giang', 'dinh muc', 'bang cong', 'tai chinh', 'timesheets'],
      },
      {
        id: 'teaching-leave',
        to: '/teaching/leave-requests',
        label: 'Đơn xin nghỉ',
        icon: 'leave',
        allowedRoles: LEAVE_REVIEW_ROLES,
        keywords: ['don xin nghi', 'phep', 'vang co phep', 'leave'],
      },
      {
        id: 'admin-centers',
        to: '/admin/centers',
        label: 'Trung tâm đào tạo',
        icon: 'departments',
        allowedRoles: ['ADMIN', 'SUPER_ADMIN'],
        requiredPermissions: ['org.centers.manage'],
        keywords: ['trung tam', 'chi nhanh', 'co so', 'tenant', 'centers'],
      },
      {
        id: 'admin-facilities',
        to: '/admin/facilities',
        label: 'Cơ sở & Phòng học',
        icon: 'timetable',
        allowedRoles: GOVERNANCE_ROLES,
        requiredPermissions: ['facilities.manage', 'timetable.coordinate'],
        keywords: ['co so', 'phong hoc', 'khai bao phong', 'chi nhanh', 'suc chua', 'ca hoc', 'facilities', 'rooms'],
      },
      {
        id: 'admin-departments',
        to: '/admin/departments',
        label: 'Cơ cấu Đơn vị',
        icon: 'departments',
        allowedRoles: GOVERNANCE_ROLES,
        requiredPermissions: ['org.departments.view', 'org.departments.manage'],
        keywords: ['co cau don vi', 'khoa', 'bo mon', 'don vi', 'truong bo mon', 'departments'],
      },
      {
        id: 'admin-accounts',
        to: '/admin/accounts',
        label: 'Tài khoản người dùng',
        icon: 'accounts',
        allowedRoles: GOVERNANCE_ROLES,
        requiredPermissions: ['users.accounts.manage'],
        keywords: ['tai khoan', 'nguoi dung', 'nhan su bo mon', 'khoa tai khoan', 'users'],
      },
      {
        id: 'admin-roles',
        to: '/admin/roles',
        label: 'Vai trò & Phân quyền',
        icon: 'shield',
        allowedRoles: GOVERNANCE_ROLES,
        requiredPermissions: ['users.roles.manage'],
        keywords: ['vai tro', 'phan quyen', 'quyen han', 'nhom quyen', 'roles'],
      },
      {
        id: 'admin-li-settings',
        to: '/admin/learning-intelligence',
        label: 'Cài đặt Learning Intelligence',
        icon: 'analytics',
        allowedRoles: ['ADMIN', 'SUPER_ADMIN'],
        requiredPermissions: ['intelligence.settings.manage'],
        keywords: ['cai dat learning intelligence', 'phan tich hoc tap', 'gan khoa hoc', 'toeic setting'],
      },
      {
        id: 'admin-menus',
        to: '/admin/menus',
        label: 'Quản lý Menu',
        icon: 'shield',
        allowedRoles: ['SUPER_ADMIN'],
        requiredPermissions: ['org.menus.manage'],
        superAdminOnly: true,
        keywords: ['quan ly menu', 'menu', 'dieu huong', 'an hien menu', 'cau hinh menu'],
      },
    ],
  },
];

export const STUDENT_NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'learn-overview',
    title: 'Học tập',
    items: [
      {
        id: 'learn-home',
        to: '/learn',
        label: 'Trang học tập',
        icon: 'learn',
        end: true,
        keywords: ['hoc tap', 'lop cua toi', 'tien do', 'diem danh'],
      },
      {
        id: 'learn-enter',
        to: '/learn?view=classes',
        label: 'Vào học',
        icon: 'classes',
        keywords: ['vao hoc', 'lop hoc', 'lop dang hoc', 'mon hoc'],
      },
      {
        id: 'learn-schedule',
        to: '/learn/schedule',
        label: 'Lịch học',
        icon: 'schedule',
        keywords: ['lich hoc', 'phong hoc truc tuyen', 'thoi khoa bieu'],
      },
    ],
  },
  {
    id: 'learn-study',
    title: 'Đánh giá',
    items: [
      {
        id: 'learn-exams',
        to: '/learn/exams',
        label: 'Bài kiểm tra',
        icon: 'assessment',
        keywords: ['thi', 'kiem tra', 'trac nghiem', 'phuc khao'],
      },
      {
        id: 'learn-intelligence',
        to: '/learn/intelligence',
        label: 'Phân tích học tập',
        icon: 'analytics',
        keywords: ['phan tich hoc tap', 'learning intelligence', 'toeic', 'diem yeu', 'diem manh', 'ca nhan hoa'],
      },
      {
        id: 'learn-assignments',
        to: '/learn/assignments',
        label: 'Bài tập',
        icon: 'courses',
        keywords: ['nop bai', 'bai tap', 'rubric', 'tai tep'],
      },
      {
        id: 'learn-leave',
        to: '/learn/leave-requests',
        label: 'Xin nghỉ phép',
        icon: 'leave',
        keywords: ['xin nghi', 'vang co phep'],
      },
    ],
  },
];

function hasRoleIntersection(userRoles: UserRole[], allowed?: UserRole[]): boolean {
  if (!allowed || allowed.length === 0) return true;
  return userRoles.some((r) => allowed.includes(r));
}

export interface NavMenuOverride {
  id: string;
  label: string;
  order: number;
  visible: boolean;
}

export const PERSONAL_NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'personal-overview',
    title: 'Tổng quan',
    items: [
      {
        id: 'personal-dashboard',
        to: '/teaching',
        label: 'Tổng quan',
        icon: 'dashboard',
        end: true,
        keywords: ['tong quan', 'dashboard', 'mo buoi ngay', 'ca nhan'],
      },
      {
        id: 'personal-calendar',
        to: '/personal/calendar',
        label: 'Lịch của tôi',
        icon: 'schedule',
        keywords: ['lich', 'calendar', 'buoi chua xep lich', 'keo tha'],
      },
    ],
  },
  {
    id: 'personal-teaching',
    title: 'Giảng dạy',
    items: [
      {
        id: 'personal-classes',
        to: '/personal/classes',
        label: 'Lớp học',
        icon: 'classes',
        keywords: ['lop hoc', 'tao lop', 'day kem', 'classes'],
      },
      {
        id: 'personal-sessions',
        to: '/personal/sessions',
        label: 'Buổi học',
        icon: 'schedule',
        keywords: ['buoi hoc', 'mo ngay', 'phong day', 'qr', 'sessions'],
      },
      {
        id: 'personal-students',
        to: '/personal/students',
        label: 'Học viên',
        icon: 'accounts',
        keywords: ['hoc vien', '1-1', 'gia su', 'students'],
      },
      {
        id: 'personal-groups',
        to: '/personal/groups',
        label: 'Nhóm học viên',
        icon: 'cohorts',
        keywords: ['nhom', 'student groups', 'lop nho'],
      },
    ],
  },
  {
    id: 'personal-content',
    title: 'Học liệu',
    items: [
      {
        id: 'personal-courses',
        to: '/personal/courses',
        label: 'Môn học',
        icon: 'curricula',
        keywords: ['mon hoc', 'tao mon', 'courses', 'subjects'],
      },
      {
        id: 'personal-lessons',
        to: '/personal/lessons',
        label: 'Bài giảng',
        icon: 'courses',
        keywords: ['bai giang', 'lesson studio', 'thu vien', 'my lessons'],
      },
      {
        id: 'teaching-banks',
        to: '/teaching/banks',
        label: 'Ngân hàng câu hỏi',
        icon: 'banks',
        keywords: ['cau hoi', 'tai lieu', 'bai tap', 'banks'],
      },
    ],
  },
  {
    id: 'personal-analytics',
    title: 'Phân tích',
    items: [
      {
        id: 'personal-intelligence',
        to: '/personal/intelligence',
        label: 'Learning Intelligence',
        icon: 'analytics',
        keywords: ['learning intelligence', 'phan tich hoc tap', 'nang luc', 'de xuat'],
      },
    ],
  },
];

export interface StudentNavClassOption {
  id: string;
  code: string;
  title: string;
  subject?: string | null;
}

export interface NavVisibilityOptions {
  showLearningIntelligence?: boolean;
  permissions?: string[];
  menuConfig?: NavMenuOverride[];
  workspaceType?: 'PERSONAL' | 'TEAM' | 'ORGANIZATION' | null;
  studentClasses?: StudentNavClassOption[];
}

function hasRequiredPermission(
  roles: UserRole[],
  permissions: string[] | undefined,
  required?: string[],
  fallbackAllowed?: UserRole[]
): boolean {
  if (roles.includes('SUPER_ADMIN')) return true;
  if (required && required.length > 0 && Array.isArray(permissions)) {
    return required.some((p) => permissions.includes(p));
  }
  return hasRoleIntersection(roles, fallbackAllowed);
}

export function getVisibleNavGroups(roles: UserRole[], options?: NavVisibilityOptions): NavGroupConfig[] {
  if (options?.workspaceType === 'PERSONAL') {
    return PERSONAL_NAV_GROUPS;
  }
  const hasStudent = roles.includes('STUDENT');
  const isStudentOnly = hasStudent && roles.every((r) => r === 'STUDENT');
  const isSuper = roles.includes('SUPER_ADMIN');
  const isAdmin = roles.includes('ADMIN') || isSuper;
  const allowLi = options?.showLearningIntelligence ?? isAdmin;
  const perms = options?.permissions;
  const overrideMap = new Map<string, NavMenuOverride>();
  if (Array.isArray(options?.menuConfig)) {
    for (const ov of options!.menuConfig!) overrideMap.set(ov.id, ov);
  }

  const isItemVisible = (item: NavItemConfig) => {
    if (item.superAdminOnly && !isSuper) return false;
    if ((item.id === 'teaching-intelligence' || item.id === 'learn-intelligence') && !allowLi) {
      return false;
    }
    const ov = overrideMap.get(item.id);
    if (ov && !ov.visible && item.id !== 'admin-menus') {
      return false;
    }
    // Check role gate OR dynamic RBAC permissions (Super Admin always passes)
    if (isSuper) return true;
    if (item.requiredPermissions && item.requiredPermissions.length > 0 && Array.isArray(perms)) {
      return item.requiredPermissions.some((p) => perms.includes(p));
    }
    return hasRequiredPermission(roles, perms, item.requiredPermissions, item.allowedRoles);
  };

  const applyOverrideAndSort = (items: NavItemConfig[], defaultLabelFn?: (it: NavItemConfig) => string) => {
    const mapped = items.map((item, idx) => {
      const ov = overrideMap.get(item.id);
      const baseLabel = defaultLabelFn ? defaultLabelFn(item) : item.label;
      const finalLabel = ov?.label && ov.label.trim() ? ov.label.trim() : baseLabel;
      const filteredChildren = item.children?.filter((c) => hasRoleIntersection(roles, c.allowedRoles));
      return {
        item: {
          ...item,
          label: finalLabel,
          children: filteredChildren && filteredChildren.length > 0 ? filteredChildren : undefined,
        },
        order: ov && Number.isFinite(ov.order) ? ov.order : idx * 10,
      };
    });
    mapped.sort((a, b) => a.order - b.order);
    return mapped.map((m) => m.item);
  };

  if (isStudentOnly) {
    const clsList = options?.studentClasses || [];
    return STUDENT_NAV_GROUPS.map((group) => ({
      ...group,
      items: applyOverrideAndSort(group.items.filter(isItemVisible)).map((item) => {
        if (item.id === 'learn-enter' && clsList.length > 0) {
          return {
            ...item,
            children: clsList.map((c) => ({
              id: `learn-class-${c.id}`,
              to: `/learn/classes/${c.id}`,
              label: c.title || c.code,
              keywords: [c.code, c.title, c.subject || ''],
            })),
          };
        }
        return item;
      }),
    })).filter((g) => g.items.length > 0);
  }

  const teachingGroups = TEACHING_NAV_GROUPS.filter((g) => hasRoleIntersection(roles, g.allowedRoles))
    .map((group) => ({
      ...group,
      items: applyOverrideAndSort(
        group.items.filter(isItemVisible),
        (item) => (item.id === 'admin-accounts' && !isAdmin ? 'Nhân sự bộ môn' : item.label)
      ),
    }))
    .filter((g) => g.items.length > 0);

  if (hasStudent) {
    const learnItems = STUDENT_NAV_GROUPS.flatMap((g) => g.items).filter(isItemVisible);
    if (learnItems.length > 0) {
      return [
        ...teachingGroups,
        {
          id: 'learn-portal',
          title: 'Không gian học viên',
          items: applyOverrideAndSort(learnItems),
        },
      ];
    }
  }

  return teachingGroups;
}

export function isFocusAssessmentRoute(pathname: string, search: string): boolean {
  if (!pathname.startsWith('/teaching/classes')) return false;
  const sp = new URLSearchParams(search);
  return (
    sp.get('focus') === 'assessment' ||
    ['exams', 'assignments', 'gradebook', 'results'].includes(sp.get('tab') || '')
  );
}

export function isNavChildActive(child: NavChildItem, pathname: string, search: string): boolean {
  const [targetPath, targetQuery = ''] = child.to.split('?');
  if (pathname !== targetPath && !pathname.startsWith(`${targetPath}/`)) return false;
  if (!targetQuery) return pathname === targetPath;
  const targetParams = new URLSearchParams(targetQuery);
  const currentParams = new URLSearchParams(search);
  const tabVal = targetParams.get('tab');
  if (tabVal) {
    const curTab = currentParams.get('tab');
    if (curTab) return curTab === tabVal;
    // Khi không có query ?tab= trên URL, tab mặc định (phần tử đầu tiên) được coi là đang mở khi bấm cha
    return tabVal === 'board' || tabVal === 'questions' || tabVal === 'analytics';
  }
  return true;
}

export function isNavItemActive(item: NavItemConfig, pathname: string, search: string): boolean {
  const basePath = item.to.split('?')[0];
  if (item.id === 'teaching-banks') {
    const scope = new URLSearchParams(search).get('scope');
    if (scope === 'EXAM_BANK') return false;
    return pathname === '/teaching/banks' || pathname.startsWith('/teaching/banks/');
  }
  if (item.id === 'teaching-exam-bank') {
    const scope = new URLSearchParams(search).get('scope');
    if (pathname.startsWith('/teaching/banks') && scope === 'EXAM_BANK') return true;
    return pathname === '/teaching/exam-bank' || pathname.startsWith('/teaching/exam-bank/');
  }
  if (item.id === 'learn-home') {
    const view = new URLSearchParams(search).get('view');
    return pathname === '/learn' && view !== 'classes';
  }
  if (item.id === 'learn-enter') {
    const view = new URLSearchParams(search).get('view');
    return (pathname === '/learn' && view === 'classes') || pathname.startsWith('/learn/classes/');
  }
  if (item.end) return pathname === basePath;
  return pathname === basePath || pathname.startsWith(`${basePath}/`);
}

interface SearchShortcutSeed {
  id: string;
  to: string;
  label: string;
  groupTitle: string;
  icon: NavIconKey;
  keywords: string[];
  allowedRoles?: UserRole[];
}

const EXTRA_SEARCH_SHORTCUTS: SearchShortcutSeed[] = [
  {
    id: 'shortcut-assessment',
    to: '/teaching/classes?focus=assessment',
    label: 'Kiểm tra, Bài tập & Điểm',
    groupTitle: 'Đào tạo',
    icon: 'assessment',
    allowedRoles: TEACHING_ROLES,
    keywords: ['kiem tra', 'bai tap', 'bang diem', 'phuc khao', 'exam', 'gradebook'],
  },
  {
    id: 'shortcut-exam-bank',
    to: '/teaching/exam-bank?tab=blueprints',
    label: 'Kho khảo thí → Ma trận đề thi',
    groupTitle: 'Đào tạo',
    icon: 'examBank',
    allowedRoles: TEACHING_ROLES,
    keywords: ['kho khao thi', 'kho de thi', 'exam bank', 'ma tran de', 'bo de', 'ngan hang de'],
  },
  {
    id: 'shortcut-banks-questions',
    to: '/teaching/banks?tab=questions',
    label: 'Kho giảng dạy → Ngân hàng câu hỏi',
    groupTitle: 'Đào tạo',
    icon: 'banks',
    allowedRoles: TEACHING_ROLES,
    keywords: ['cau hoi', 'trac nghiem', 'tu luan', 'import'],
  },
  {
    id: 'shortcut-timetable-facilities',
    to: '/teaching/timetable?tab=facilities',
    label: 'Xếp thời khóa biểu → Cơ sở, Phòng & Lịch bận',
    groupTitle: 'Vận hành & Tổ chức',
    icon: 'timetable',
    allowedRoles: GOVERNANCE_ROLES,
    keywords: ['co so', 'phong hoc', 'ngay nghi le', 'lich ban giang vien'],
  },
  {
    id: 'shortcut-hours-timesheets',
    to: '/teaching/hours?tab=timesheets',
    label: 'Giờ giảng → Chốt bảng giờ giảng',
    groupTitle: 'Vận hành & Tổ chức',
    icon: 'hours',
    allowedRoles: TEACHING_ROLES,
    keywords: ['bang cong thang', 'xuat csv tai chinh', 'khoa so'],
  },
  {
    id: 'shortcut-hours-quotas',
    to: '/teaching/hours?tab=quotas',
    label: 'Giờ giảng → Định mức giờ giảng',
    groupTitle: 'Vận hành & Tổ chức',
    icon: 'hours',
    allowedRoles: QUOTA_ADMIN_ROLES,
    keywords: ['dinh muc', 'so phut mot tiet', 'quota'],
  },
];

export function getSearchableActions(roles: UserRole[], options?: NavVisibilityOptions): SearchableActionItem[] {
  const groups = getVisibleNavGroups(roles, options);
  const items: SearchableActionItem[] = [];
  for (const g of groups) {
    for (const item of g.items) {
      items.push({
        id: item.id,
        to: item.to,
        label: item.label,
        groupTitle: g.title,
        icon: item.icon,
        keywords: [...(item.keywords || []), item.label.toLowerCase(), g.title.toLowerCase()],
      });
    }
  }
  const isStudentOnly = roles.includes('STUDENT') && roles.every((r) => r === 'STUDENT');
  if (!isStudentOnly) {
    for (const sc of EXTRA_SEARCH_SHORTCUTS) {
      if (!hasRoleIntersection(roles, sc.allowedRoles)) continue;
      items.push({
        id: sc.id,
        to: sc.to,
        label: sc.label,
        groupTitle: sc.groupTitle,
        icon: sc.icon,
        keywords: [...sc.keywords, sc.label.toLowerCase(), sc.groupTitle.toLowerCase()],
      });
    }
  }
  return items;
}

export function toCanonicalNavTarget(rawUrl: string): string {
  const [rawPath = '/', rawQuery = ''] = String(rawUrl || '/').split('?');
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath || '/';
  const sp = new URLSearchParams(rawQuery);

  if (sp.get('page') === '1') sp.delete('page');

  if (path === '/teaching' || path === '/learn') {
    if (sp.get('view') === 'overview') sp.delete('view');
  } else if (/^\/teaching\/courses\/[^/]+$/.test(path)) {
    if (sp.get('sub') === 'general') sp.delete('sub');
    const sec = sp.get('section');
    if (sec === 'info' && !sp.get('sub')) sp.delete('section');
    if ((sec === 'banks' || sec === 'exam-bank') && sp.get('tab') === 'questions') sp.delete('tab');
  } else if (/^\/teaching\/classes\/[^/]+$/.test(path)) {
    if (sp.get('tab') === 'overview') sp.delete('tab');
  } else if (/^\/teaching\/curricula\/[^/]+$/.test(path)) {
    if (sp.get('tab') === 'overview') sp.delete('tab');
  } else if (/^\/teaching\/cohorts\/[^/]+$/.test(path)) {
    if (sp.get('tab') === 'students') sp.delete('tab');
  } else if (path === '/teaching/banks' || path === '/teaching/exam-bank') {
    if (sp.get('tab') === 'questions') sp.delete('tab');
    if (path === '/teaching/banks' && sp.get('scope') === 'TEACHING_BANK') sp.delete('scope');
  } else if (path === '/teaching/timetable') {
    if (sp.get('tab') === 'board') sp.delete('tab');
    if (sp.get('tab') === 'facilities') sp.set('tab', 'campuses');
  } else if (path === '/teaching/hours') {
    if (sp.get('tab') === 'analytics') sp.delete('tab');
  } else if (/^\/learn\/classes\/[^/]+$/.test(path)) {
    if (sp.get('tab') === 'lessons') sp.delete('tab');
  }

  const entries = Array.from(sp.entries()).sort(([a], [b]) => a.localeCompare(b));
  const normalizedQuery = new URLSearchParams(entries).toString();
  return normalizedQuery ? `${path}?${normalizedQuery}` : path;
}

export function resolveBreadcrumbs(
  pathname: string,
  search: string,
  roles: UserRole[],
  extraTrail: BreadcrumbCrumb[] = []
): BreadcrumbCrumb[] {
  const isStudentOnly = roles.includes('STUDENT') && roles.every((r) => r === 'STUDENT');
  const isAdmin = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
  const inStudentPortal = isStudentOnly || pathname.startsWith('/learn');
  const accountsLabel = isAdmin ? 'Tài khoản người dùng' : 'Nhân sự bộ môn';
  const focusAssessment = isFocusAssessmentRoute(pathname, search);
  const sp = new URLSearchParams(search);
  const tab = sp.get('tab') || '';
  const view = sp.get('view') || '';

  const crumbs: BreadcrumbCrumb[] = [
    {
      label: inStudentPortal ? 'Trang học tập' : 'Tổng quan',
      to: inStudentPortal ? '/learn' : '/teaching',
    },
  ];

  const appendExtraTrail = () => {
    for (const extra of extraTrail) {
      const prev = crumbs[crumbs.length - 1];
      if (prev && prev.label === extra.label) {
        if (extra.to) prev.to = extra.to;
      } else {
        crumbs.push({ ...extra });
      }
    }
  };

  if (pathname === '/teaching') {
    if (view === 'pending') crumbs.push({ label: 'Việc cần xử lý' });
    else if (view === 'alerts') crumbs.push({ label: 'Cảnh báo' });
    appendExtraTrail();
    return crumbs;
  }

  if (pathname === '/learn') {
    appendExtraTrail();
    return crumbs;
  }

  if (pathname.startsWith('/teaching/courses')) {
    crumbs.push({ label: 'Môn học', to: '/teaching/courses' });
  } else if (pathname.startsWith('/teaching/curricula')) {
    crumbs.push({ label: 'Khung chương trình', to: '/teaching/curricula' });
  } else if (pathname.startsWith('/teaching/cohorts')) {
    crumbs.push({ label: 'Khóa học', to: '/teaching/cohorts' });
  } else if (focusAssessment) {
    crumbs.push({ label: 'Kiểm tra, Bài tập & Điểm', to: '/teaching/classes?focus=assessment' });
  } else if (pathname.startsWith('/teaching/classes')) {
    crumbs.push({ label: 'Lớp môn học', to: '/teaching/classes' });
  } else if (pathname.startsWith('/teaching/exam-bank')) {
    crumbs.push({ label: 'Kho khảo thí', to: '/teaching/exam-bank' });
    if (tab === 'blueprints') crumbs.push({ label: 'Ma trận đề thi' });
    else if (tab === 'paper_sets') crumbs.push({ label: 'Ngân hàng đề thi' });
    else crumbs.push({ label: 'Ngân hàng câu hỏi' });
  } else if (pathname.startsWith('/teaching/banks')) {
    const scope = sp.get('scope');
    if (scope === 'EXAM_BANK') {
      crumbs.push({ label: 'Kho khảo thí', to: '/teaching/exam-bank' });
      if (tab === 'blueprints') crumbs.push({ label: 'Ma trận đề thi' });
      else if (tab === 'paper_sets') crumbs.push({ label: 'Ngân hàng đề thi' });
      else crumbs.push({ label: 'Ngân hàng câu hỏi' });
    } else {
      crumbs.push({ label: 'Kho giảng dạy', to: '/teaching/banks' });
      if (tab === 'assessments' || tab === 'assignments' || tab === 'exam_templates') {
        crumbs.push({ label: 'Ngân hàng bài tập/kiểm tra' });
      } else if (tab === 'blueprints') crumbs.push({ label: 'Ma trận kiểm tra' });
      else if (tab === 'resources') crumbs.push({ label: 'Ngân hàng tài liệu' });
      else crumbs.push({ label: 'Ngân hàng câu hỏi' });
    }
  } else if (pathname.startsWith('/teaching/timetable')) {
    crumbs.push({ label: 'Xếp thời khóa biểu', to: '/teaching/timetable' });
    if (tab === 'facilities' || tab === 'campuses') crumbs.push({ label: 'Cơ sở' });
    else if (tab === 'classrooms') crumbs.push({ label: 'Phòng học' });
    else if (tab === 'shifts') crumbs.push({ label: 'Ca học' });
    else if (tab === 'holidays') crumbs.push({ label: 'Ngày nghỉ' });
    else if (tab === 'availability') crumbs.push({ label: 'Lịch bận GV' });
    else crumbs.push({ label: 'Bảng xếp thời khóa biểu' });
  } else if (pathname.startsWith('/teaching/schedule')) {
    crumbs.push({ label: 'Lịch giảng dạy', to: '/teaching/schedule' });
  } else if (pathname.startsWith('/teaching/hours')) {
    crumbs.push({ label: 'Giờ giảng', to: '/teaching/hours' });
    if (tab === 'timesheets') crumbs.push({ label: 'Chốt bảng giờ giảng' });
    else if (tab === 'quotas') crumbs.push({ label: 'Định mức giờ giảng' });
    else crumbs.push({ label: 'Thống kê & Ghi nhận buổi dạy' });
  } else if (pathname.startsWith('/teaching/leave-requests')) {
    crumbs.push({ label: 'Đơn xin nghỉ', to: '/teaching/leave-requests' });
  } else if (pathname.startsWith('/teaching/intelligence')) {
    crumbs.push({ label: 'Phân tích học tập', to: '/teaching/intelligence' });
  } else if (pathname.startsWith('/personal/courses')) {
    crumbs.push({ label: 'Môn học của tôi', to: '/personal/courses' });
  } else if (pathname.startsWith('/personal/classes')) {
    crumbs.push({ label: 'Lớp học của tôi', to: '/personal/classes' });
  } else if (pathname.startsWith('/personal/lessons')) {
    crumbs.push({ label: 'Thư viện bài giảng', to: '/personal/lessons' });
    if (/^\/personal\/lessons\/[^/]+$/.test(pathname)) crumbs.push({ label: 'Biên soạn bài giảng' });
  } else if (pathname.startsWith('/personal/sessions')) {
    crumbs.push({ label: 'Buổi học', to: '/personal/sessions' });
    if (pathname.endsWith('/room')) crumbs.push({ label: 'Phòng dạy' });
  } else if (pathname.startsWith('/personal/students')) {
    crumbs.push({ label: 'Học viên', to: '/personal/students' });
  } else if (pathname.startsWith('/personal/groups')) {
    crumbs.push({ label: 'Nhóm học viên', to: '/personal/groups' });
  } else if (pathname.startsWith('/personal/calendar')) {
    crumbs.push({ label: 'Lịch của tôi', to: '/personal/calendar' });
  } else if (pathname.startsWith('/personal/intelligence')) {
    crumbs.push({ label: 'Learning Intelligence', to: '/personal/intelligence' });
  } else if (pathname.startsWith('/admin/centers')) {
    crumbs.push({ label: 'Trung tâm đào tạo', to: '/admin/centers' });
  } else if (pathname.startsWith('/admin/facilities')) {
    crumbs.push({ label: 'Cơ sở & Phòng học', to: '/admin/facilities' });
  } else if (pathname.startsWith('/admin/learning-intelligence')) {
    crumbs.push({ label: 'Cài đặt Learning Intelligence', to: '/admin/learning-intelligence' });
  } else if (pathname.startsWith('/admin/menus')) {
    crumbs.push({ label: 'Quản lý Menu', to: '/admin/menus' });
  } else if (pathname.startsWith('/admin/departments')) {
    crumbs.push({ label: 'Cơ cấu Đơn vị', to: '/admin/departments' });
  } else if (pathname.startsWith('/admin/accounts')) {
    crumbs.push({ label: accountsLabel, to: '/admin/accounts' });
  } else if (pathname.startsWith('/admin/roles')) {
    crumbs.push({ label: 'Vai trò & Phân quyền', to: '/admin/roles' });
  } else if (pathname.startsWith('/learn/exams')) {
    crumbs.push({ label: 'Bài kiểm tra', to: '/learn/exams' });
  } else if (pathname.startsWith('/learn/intelligence')) {
    crumbs.push({ label: 'Phân tích học tập', to: '/learn/intelligence' });
  } else if (pathname.startsWith('/learn/assignments')) {
    crumbs.push({ label: 'Bài tập', to: '/learn/assignments' });
  } else if (pathname.startsWith('/learn/schedule')) {
    crumbs.push({ label: 'Lịch học', to: '/learn/schedule' });
  } else if (pathname.startsWith('/learn/leave-requests')) {
    crumbs.push({ label: 'Xin nghỉ phép', to: '/learn/leave-requests' });
  } else if (pathname.startsWith('/learn/classes')) {
    // chi tiết lớp học viên đi từ Trang học tập -> extraTrail
  }

  appendExtraTrail();

  if (pathname.endsWith('/studio') && crumbs[crumbs.length - 1]?.label !== 'Lesson Studio') {
    crumbs.push({ label: 'Lesson Studio' });
  }
  if (pathname.endsWith('/attendance') && crumbs[crumbs.length - 1]?.label !== 'Điểm danh buổi học') {
    crumbs.push({ label: 'Điểm danh buổi học' });
  }
  if (pathname.endsWith('/live') && crumbs[crumbs.length - 1]?.label !== 'Phòng học trực tuyến') {
    crumbs.push({ label: 'Phòng học trực tuyến' });
  }

  return crumbs;
}

export type TopNavEntry =
  | { type: 'link'; id: string; item: NavItemConfig }
  | { type: 'menu'; id: string; label: string; icon: NavIconKey; items: NavItemConfig[] };

const TOP_DIRECT_IDS = [
  'teaching-dashboard',
  'teaching-schedule',
  'teaching-courses',
  'teaching-classes',
] as const;

const TOP_ACADEMIC_IDS = [
  'teaching-curricula',
  'teaching-cohorts',
  'teaching-banks',
  'teaching-exam-bank',
  'teaching-intelligence',
] as const;
const TOP_OPERATIONS_IDS = [
  'teaching-timetable',
  'teaching-hours',
  'teaching-leave',
  'admin-centers',
  'admin-facilities',
  'admin-departments',
  'admin-accounts',
  'admin-roles',
  'admin-li-settings',
  'admin-menus',
] as const;

function pushGroupOrSingleLink(
  entries: TopNavEntry[],
  id: string,
  label: string,
  icon: NavIconKey,
  items: NavItemConfig[]
): void {
  if (items.length === 1) {
    entries.push({ type: 'link', id: items[0].id, item: items[0] });
  } else if (items.length >= 2) {
    entries.push({ type: 'menu', id, label, icon, items });
  }
}

/** Chuyển cấu hình điều hướng theo RBAC sang thanh menu ngang gọn trên 1 hàng header. */
export function getTopNavEntries(roles: UserRole[], options?: NavVisibilityOptions): TopNavEntry[] {
  if (options?.workspaceType === 'PERSONAL') {
    const direct: NavItemConfig[] = [
      PERSONAL_NAV_GROUPS[0].items[0], // Tổng quan
      PERSONAL_NAV_GROUPS[0].items[1], // Lịch của tôi
      PERSONAL_NAV_GROUPS[1].items[0], // Lớp học
      PERSONAL_NAV_GROUPS[2].items[0], // Môn học
      PERSONAL_NAV_GROUPS[2].items[1], // Bài giảng
      PERSONAL_NAV_GROUPS[1].items[2], // Học viên
    ];
    return [
      ...direct.map((item) => ({ type: 'link' as const, id: item.id, item })),
      {
        type: 'menu',
        id: 'personal-more',
        label: 'Thêm',
        icon: 'analytics',
        items: [
          PERSONAL_NAV_GROUPS[1].items[1], // Buổi học
          PERSONAL_NAV_GROUPS[1].items[3], // Nhóm học viên
          PERSONAL_NAV_GROUPS[2].items[2], // Ngân hàng câu hỏi
          PERSONAL_NAV_GROUPS[3].items[0], // Learning Intelligence
        ],
      },
    ];
  }
  const hasStudent = roles.includes('STUDENT');
  const isStudentOnly = hasStudent && roles.every((r) => r === 'STUDENT');
  const isGovernance = roles.some((r) =>
    ['ADMIN', 'SUPER_ADMIN', 'HEAD_OF_UNIT', 'ACADEMIC_STAFF', 'HEAD_OF_DEPARTMENT'].includes(r)
  );
  const visibleGroups = getVisibleNavGroups(roles, options);

  if (isStudentOnly) {
    const clsList = options?.studentClasses || [];
    return visibleGroups.flatMap((g) => g.items).map((item) => {
      if (item.id === 'learn-enter' && clsList.length > 0) {
        return {
          type: 'menu' as const,
          id: 'top-menu-learn-enter',
          label: item.label,
          icon: item.icon,
          items: [
            ...clsList.map((c) => ({
              id: `top-learn-class-${c.id}`,
              to: `/learn/classes/${c.id}`,
              label: c.code ? `${c.code} · ${c.title}` : c.title,
              icon: 'classes' as NavIconKey,
            })),
            {
              id: 'top-learn-classes-all',
              to: '/learn?view=classes',
              label: 'Xem tất cả lớp học',
              icon: 'learn' as NavIconKey,
            },
          ],
        };
      }
      return {
        type: 'link' as const,
        id: item.id,
        item,
      };
    });
  }

  const byId = new Map<string, NavItemConfig>();
  for (const group of visibleGroups) {
    for (const item of group.items) {
      byId.set(item.id, item);
    }
  }

  const entries: TopNavEntry[] = [];
  for (const id of TOP_DIRECT_IDS) {
    const item = byId.get(id);
    if (item) entries.push({ type: 'link', id: item.id, item });
  }

  const academicItems = TOP_ACADEMIC_IDS.map((id) => byId.get(id)).filter((x): x is NavItemConfig => Boolean(x));
  pushGroupOrSingleLink(entries, 'top-menu-academic', 'Đào tạo', 'curricula', academicItems);

  const opsItems = TOP_OPERATIONS_IDS.map((id) => byId.get(id)).filter((x): x is NavItemConfig => Boolean(x));
  pushGroupOrSingleLink(
    entries,
    'top-menu-operations',
    isGovernance ? 'Vận hành & Tổ chức' : 'Vận hành',
    isGovernance ? 'departments' : 'hours',
    opsItems
  );

  const studentPortal = visibleGroups.find((g) => g.id === 'learn-portal');
  if (studentPortal && studentPortal.items.length > 0) {
    pushGroupOrSingleLink(entries, 'top-menu-student', 'Học viên', 'learn', studentPortal.items);
  }

  return entries;
}
