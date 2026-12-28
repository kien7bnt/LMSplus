import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthenticatedUser, apiLogout, getActiveWorkspaceId, getSavedAuthUser, syncSavedAuthUser } from './api/elearningClient';
import { AuthPage } from './components/elearning/AuthPage';
import { AppLayout } from './layout/AppLayout';
import { personalApi } from './personal/api';
import { masterApi, NotificationItem, teachingApi } from './teaching/api';
import { Loading, useToast } from './teaching/ui';
import { UserRole } from './types/elearning';

const AdminAccountsPage = lazy(() => import('./teaching/pages/account/AdminAccountsPage').then((m) => ({ default: m.AdminAccountsPage })));
const RbacRolesPage = lazy(() => import('./teaching/pages/account/RbacRolesPage').then((m) => ({ default: m.RbacRolesPage })));
const DepartmentsPage = lazy(() => import('./teaching/pages/account/DepartmentsPage').then((m) => ({ default: m.DepartmentsPage })));
const TrainingCentersPage = lazy(() => import('./teaching/pages/account/TrainingCentersPage').then((m) => ({ default: m.TrainingCentersPage })));
const FacilitiesPage = lazy(() => import('./teaching/pages/schedule/FacilitiesPage').then((m) => ({ default: m.FacilitiesPage })));
const MenuManagementPage = lazy(() => import('./teaching/pages/account/MenuManagementPage').then((m) => ({ default: m.MenuManagementPage })));
const AttendancePage = lazy(() => import('./teaching/pages/schedule/AttendancePage').then((m) => ({ default: m.AttendancePage })));
const BanksPage = lazy(() => import('./teaching/pages/banks/BanksPage').then((m) => ({ default: m.BanksPage })));
const ClassDetailPage = lazy(() => import('./teaching/pages/classes/ClassDetailPage').then((m) => ({ default: m.ClassDetailPage })));
const ClassListPage = lazy(() => import('./teaching/pages/classes/ClassListPage').then((m) => ({ default: m.ClassListPage })));
const CohortDetailPage = lazy(() => import('./teaching/pages/cohorts/CohortDetailPage').then((m) => ({ default: m.CohortDetailPage })));
const CohortListPage = lazy(() => import('./teaching/pages/cohorts/CohortListPage').then((m) => ({ default: m.CohortListPage })));
const CourseDetailPage = lazy(() => import('./teaching/pages/courses/CourseDetailPage').then((m) => ({ default: m.CourseDetailPage })));
const CourseListPage = lazy(() => import('./teaching/pages/courses/CourseListPage').then((m) => ({ default: m.CourseListPage })));
const CurriculumDetailPage = lazy(() => import('./teaching/pages/curricula/CurriculumDetailPage').then((m) => ({ default: m.CurriculumDetailPage })));
const CurriculumListPage = lazy(() => import('./teaching/pages/curricula/CurriculumPages').then((m) => ({ default: m.CurriculumListPage })));
const StaffLeaveRequestsPage = lazy(() => import('./teaching/pages/schedule/LeaveRequestsPage').then((m) => ({ default: m.StaffLeaveRequestsPage })));
const StudentLeaveRequestsPage = lazy(() => import('./teaching/pages/schedule/LeaveRequestsPage').then((m) => ({ default: m.StudentLeaveRequestsPage })));
const SchedulePage = lazy(() => import('./teaching/pages/schedule/SchedulePage').then((m) => ({ default: m.SchedulePage })));
const TeachingHoursPage = lazy(() => import('./teaching/pages/schedule/TeachingHoursPage').then((m) => ({ default: m.TeachingHoursPage })));
const TimetablePage = lazy(() => import('./teaching/pages/schedule/TimetablePage').then((m) => ({ default: m.TimetablePage })));
const StudentAssignmentsPage = lazy(() => import('./teaching/pages/student/StudentAssessmentPages').then((m) => ({ default: m.StudentAssignmentsPage })));
const StudentExamAttemptPage = lazy(() => import('./teaching/pages/student/StudentAssessmentPages').then((m) => ({ default: m.StudentExamAttemptPage })));
const StudentExamsPage = lazy(() => import('./teaching/pages/student/StudentAssessmentPages').then((m) => ({ default: m.StudentExamsPage })));
const StudentClassPage = lazy(() => import('./teaching/pages/student/StudentPages').then((m) => ({ default: m.StudentClassPage })));
const StudentHomePage = lazy(() => import('./teaching/pages/student/StudentPages').then((m) => ({ default: m.StudentHomePage })));
const StudentLessonPage = lazy(() => import('./teaching/pages/student/StudentPages').then((m) => ({ default: m.StudentLessonPage })));
const TeachingDashboard = lazy(() => import('./teaching/pages/dashboard/TeachingDashboard').then((m) => ({ default: m.TeachingDashboard })));
const LearningIntelligencePage = lazy(() => import('./teaching/pages/intelligence/LearningIntelligencePage').then((m) => ({ default: m.LearningIntelligencePage })));
const VirtualSessionPage = lazy(() => import('./teaching/pages/schedule/VirtualSessionPage').then((m) => ({ default: m.VirtualSessionPage })));
const LessonStudioPage = lazy(() => import('./teaching/studio/LessonStudioPage').then((m) => ({ default: m.LessonStudioPage })));

// Personal Teaching Mode pages
const PersonalDashboardPage = lazy(() => import('./personal/pages/PersonalDashboardPage').then((m) => ({ default: m.PersonalDashboardPage })));
const MyLessonsPage = lazy(() => import('./personal/pages/MyLessonsPage').then((m) => ({ default: m.MyLessonsPage })));
const PersonalLessonEditorPage = lazy(() => import('./personal/pages/PersonalLessonEditorPage').then((m) => ({ default: m.PersonalLessonEditorPage })));
const FlexibleSessionsPage = lazy(() => import('./personal/pages/FlexibleSessionsPage').then((m) => ({ default: m.FlexibleSessionsPage })));
const TeachingRoomPage = lazy(() => import('./personal/pages/TeachingRoomPage').then((m) => ({ default: m.TeachingRoomPage })));
const JoinSessionPage = lazy(() => import('./personal/pages/JoinSessionPage').then((m) => ({ default: m.JoinSessionPage })));
const PersonalStudentsPage = lazy(() => import('./personal/pages/PersonalStudentsPage').then((m) => ({ default: m.PersonalStudentsPage })));
const StudentGroupsPage = lazy(() => import('./personal/pages/StudentGroupsPage').then((m) => ({ default: m.StudentGroupsPage })));
const MyCalendarPage = lazy(() => import('./personal/pages/MyCalendarPage').then((m) => ({ default: m.MyCalendarPage })));
const PersonalIntelligencePage = lazy(() => import('./personal/pages/PersonalIntelligencePage').then((m) => ({ default: m.PersonalIntelligencePage })));
const PersonalCoursesPage = lazy(() => import('./personal/pages/PersonalCoursesPage').then((m) => ({ default: m.PersonalCoursesPage })));
const PersonalClassesPage = lazy(() => import('./personal/pages/PersonalClassesPage').then((m) => ({ default: m.PersonalClassesPage })));

const THEME_STORAGE_KEY = 'lmsplus_theme_v1';

const BanksRouteEntry: React.FC<{ isStudentOnly: boolean; homePath: string }> = ({ isStudentOnly, homePath }) => {
  const loc = useLocation();
  if (isStudentOnly) return <Navigate to={homePath} replace />;
  const sp = new URLSearchParams(loc.search);
  if (sp.get('scope') === 'EXAM_BANK') {
    sp.delete('scope');
    const query = sp.toString();
    return <Navigate to={`/teaching/exam-bank${query ? `?${query}` : ''}`} replace />;
  }
  return <BanksPage key="teaching-bank" lockedScope="TEACHING_BANK" />;
};

export const App: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [currentUser, setCurrentUser] = useState<AuthenticatedUser | null>(getSavedAuthUser);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [activeWorkspaceType, setActiveWorkspaceType] = useState<'PERSONAL' | 'TEAM' | 'ORGANIZATION' | null>(
    () => {
      const saved = getSavedAuthUser();
      if (!saved) return null;
      return saved.is_personal_teacher || (saved.roles || []).includes('PERSONAL_TEACHER') ? 'PERSONAL' : null;
    }
  );

  useEffect(() => {
    if (!currentUser?.id) {
      setActiveWorkspaceType(null);
      return;
    }
    let alive = true;
    const syncWs = (ev?: Event) => {
      const detail = (ev as CustomEvent<{ workspaceType?: string | null }> | undefined)?.detail;
      if (detail?.workspaceType) {
        setActiveWorkspaceType(detail.workspaceType as 'PERSONAL' | 'TEAM' | 'ORGANIZATION');
        return;
      }
      personalApi
        .listWorkspaces()
        .then((res) => {
          if (!alive) return;
          const activeId = getActiveWorkspaceId();
          const cur = (res.items || []).find((w) => w.id === activeId) || (res.items || [])[0] || null;
          setActiveWorkspaceType(cur ? cur.workspace_type : null);
        })
        .catch(() => {
          if (alive) setActiveWorkspaceType(null);
        });
    };
    syncWs();
    window.addEventListener('lmsplus:workspace-changed', syncWs);
    return () => {
      alive = false;
      window.removeEventListener('lmsplus:workspace-changed', syncWs);
    };
  }, [currentUser?.id]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'airbnb-light');
    try {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const onExpired = () => {
      setCurrentUser(null);
      toast({ tone: 'info', title: 'Phiên đăng nhập đã hết hạn', detail: 'Vui lòng đăng nhập lại để tiếp tục.' });
    };
    window.addEventListener('lmsplus:session-expired', onExpired);
    return () => window.removeEventListener('lmsplus:session-expired', onExpired);
  }, [toast]);

  useEffect(() => {
    const userId = currentUser?.id;
    if (!userId) return;
    let cancelled = false;
    let lastSyncedAt = 0;

    const syncMe = () => {
      lastSyncedAt = Date.now();
      teachingApi
        .me()
        .then((res) => {
          if (cancelled) return;
          const patch: Partial<AuthenticatedUser> = {
            id: res.user.id,
            ...(res.user.code ? { code: res.user.code } : {}),
            full_name: res.user.full_name,
            email: res.user.email,
            roles: res.user.roles as UserRole[],
            is_personal_teacher: Boolean((res.user as { is_personal_teacher?: boolean }).is_personal_teacher),
            effective_roles: res.user.effective_roles,
            role_labels: res.user.role_labels,
            permissions: res.user.permissions,
            department_id: res.user.department_id,
            tenant_id: res.user.tenant_id,
            home_tenant_id: res.user.home_tenant_id,
            tenant: res.user.tenant || res.tenant || null,
            available_tenants: res.user.available_tenants || res.available_tenants || [],
          };
          syncSavedAuthUser(patch);
          setCurrentUser((prev) => (prev ? { ...prev, ...patch } : prev));
        })
        .catch(() => {
          if (!cancelled && !getSavedAuthUser()) setCurrentUser(null);
        });
    };

    const onForcedRefresh = () => syncMe();
    const onWindowFocus = () => {
      if (Date.now() - lastSyncedAt > 15_000) syncMe();
    };

    syncMe();
    window.addEventListener('lmsplus:auth-refresh', onForcedRefresh);
    window.addEventListener('focus', onWindowFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('lmsplus:auth-refresh', onForcedRefresh);
      window.removeEventListener('focus', onWindowFocus);
    };
  }, [currentUser?.id, location.pathname]);

  const refreshNotifications = () => {
    if (!currentUser) return;
    masterApi
      .listNotifications()
      .then((res) => {
        setNotifications(res.items || []);
        setUnreadCount(Number(res.unread_count || 0));
      })
      .catch(() => {
        // non-blocking
      });
  };

  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    masterApi
      .listNotifications()
      .then((res) => {
        if (cancelled) return;
        setNotifications(res.items || []);
        setUnreadCount(Number(res.unread_count || 0));
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, location.pathname]);

  // Public / guest QR session join route — accessible without login
  if (location.pathname === '/join' || location.pathname.startsWith('/join/')) {
    return (
      <Suspense fallback={<div style={{ padding: 24 }}><Loading rows={4} /></div>}>
        <Routes>
          <Route path="/join" element={<JoinSessionPage />} />
          <Route path="/join/:code" element={<JoinSessionPage />} />
        </Routes>
      </Suspense>
    );
  }

  if (!currentUser) {
    return (
      <AuthPage
        onAuthSuccess={(user, msg) => {
          setCurrentUser(user);
          if (user.is_personal_teacher) setActiveWorkspaceType('PERSONAL');
          toast({ tone: 'success', title: msg });
          const eff = (user.effective_roles && user.effective_roles.length > 0 ? user.effective_roles : user.roles) || [];
          const studentOnly = eff.includes('STUDENT') && eff.every((r) => r === 'STUDENT');
          navigate(studentOnly ? '/learn' : '/teaching', { replace: true });
        }}
      />
    );
  }

  const roles = ((currentUser.effective_roles && currentUser.effective_roles.length > 0 ? currentUser.effective_roles : currentUser.roles) || []) as UserRole[];
  const userPerms = Array.isArray(currentUser.permissions) ? currentUser.permissions : null;
  const hasPerm = (permKeys: string[], fallback: boolean) =>
    roles.includes('SUPER_ADMIN')
      ? true
      : userPerms
        ? permKeys.some((k) => userPerms.includes(k))
        : fallback;

  const isSuperAdmin = roles.includes('SUPER_ADMIN');
  const isStudentOnly = roles.includes('STUDENT') && roles.every((r) => r === 'STUDENT');
  const isAdmin = roles.includes('ADMIN') || isSuperAdmin;
  const isStaff = roles.includes('ACADEMIC_STAFF');
  const isHod = roles.includes('HEAD_OF_DEPARTMENT') || roles.includes('HEAD_OF_UNIT');
  const isInstructor = roles.includes('INSTRUCTOR');
  const canManageCenters = hasPerm(['org.centers.manage'], isAdmin);
  const canManageFacilities = hasPerm(['facilities.manage', 'timetable.coordinate'], isAdmin || isStaff || isHod);
  const canViewGovernance = hasPerm(['org.departments.view', 'org.departments.manage', 'users.accounts.manage', 'users.roles.manage'], isAdmin || isStaff || isHod);
  const canManageAccounts = hasPerm(['users.accounts.manage'], isAdmin || isStaff || isHod);
  const canManageRoles = hasPerm(['users.roles.manage'], isAdmin || isStaff || isHod);
  const canManageLiSettings = hasPerm(['intelligence.settings.manage'], isAdmin);
  const canCoordinateTraining = hasPerm(['timetable.coordinate'], isAdmin || isStaff || isHod);
  const canReviewLeaves = hasPerm(['classes.leave_forum.moderate'], isAdmin || isStaff || isHod || isInstructor);
  const homePath = isStudentOnly ? '/learn' : '/teaching';

  const handleMarkNotificationRead = async (id: string) => {
    try {
      await masterApi.markNotificationRead(id);
      setNotifications((prev) => prev.map((x) => (x.id === id ? { ...x, is_read: true } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // non-blocking
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await masterApi.markAllNotificationsRead();
      setNotifications((prev) => prev.map((x) => ({ ...x, is_read: true })));
      setUnreadCount(0);
    } catch {
      // non-blocking
    }
  };

  const handleLogout = () => {
    apiLogout();
    setCurrentUser(null);
    toast({ tone: 'info', title: 'Bạn đã đăng xuất khỏi hệ thống' });
    navigate('/', { replace: true });
  };

  return (
    <AppLayout
      user={currentUser}
      onLogout={handleLogout}
      notifications={notifications}
      unreadCount={unreadCount}
      onRefreshNotifications={refreshNotifications}
      onMarkNotificationRead={handleMarkNotificationRead}
      onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
    >
      <Suspense fallback={<div style={{ padding: 24 }}><Loading rows={5} /></div>}>
        <Routes>
          <Route path="/" element={<Navigate to={homePath} replace />} />

          {/* Cổng Giảng dạy & Đào tạo */}
          <Route
            path="/teaching"
            element={
              isStudentOnly
                ? <Navigate to="/learn" replace />
                : activeWorkspaceType === 'PERSONAL'
                  ? <PersonalDashboardPage />
                  : <TeachingDashboard />
            }
          />
          {/* Không gian giảng dạy cá nhân */}
          <Route path="/personal/courses" element={isStudentOnly ? <Navigate to="/learn" replace /> : <PersonalCoursesPage />} />
          <Route path="/personal/classes" element={isStudentOnly ? <Navigate to="/learn" replace /> : <PersonalClassesPage />} />
          <Route path="/personal/lessons" element={isStudentOnly ? <Navigate to="/learn" replace /> : <MyLessonsPage />} />
          <Route path="/personal/lessons/:lessonId" element={isStudentOnly ? <Navigate to="/learn" replace /> : <PersonalLessonEditorPage />} />
          <Route path="/personal/sessions" element={isStudentOnly ? <Navigate to="/learn" replace /> : <FlexibleSessionsPage />} />
          <Route path="/personal/sessions/:sessionId/room" element={isStudentOnly ? <Navigate to="/learn" replace /> : <TeachingRoomPage />} />
          <Route path="/personal/students" element={isStudentOnly ? <Navigate to="/learn" replace /> : <PersonalStudentsPage />} />
          <Route path="/personal/groups" element={isStudentOnly ? <Navigate to="/learn" replace /> : <StudentGroupsPage />} />
          <Route path="/personal/calendar" element={isStudentOnly ? <Navigate to="/learn" replace /> : <MyCalendarPage />} />
          <Route path="/personal/intelligence" element={isStudentOnly ? <Navigate to="/learn" replace /> : <PersonalIntelligencePage />} />
          <Route path="/teaching/curricula" element={canCoordinateTraining ? <CurriculumListPage /> : <Navigate to={homePath} replace />} />
          <Route path="/teaching/curricula/:curriculumId" element={isStudentOnly ? <Navigate to="/learn" replace /> : <CurriculumDetailPage />} />
          <Route path="/teaching/cohorts" element={canCoordinateTraining ? <CohortListPage /> : <Navigate to={homePath} replace />} />
          <Route path="/teaching/cohorts/:cohortId" element={isStudentOnly ? <Navigate to="/learn" replace /> : <CohortDetailPage />} />
          <Route path="/teaching/banks" element={<BanksRouteEntry isStudentOnly={isStudentOnly} homePath={homePath} />} />
          <Route path="/teaching/exam-bank" element={isStudentOnly ? <Navigate to="/learn" replace /> : <BanksPage key="exam-bank" lockedScope="EXAM_BANK" />} />
          <Route path="/teaching/leave-requests" element={canReviewLeaves ? <StaffLeaveRequestsPage /> : <Navigate to={homePath} replace />} />
          <Route path="/teaching/courses" element={isStudentOnly ? <Navigate to="/learn" replace /> : <CourseListPage />} />
          <Route path="/teaching/courses/:courseId" element={isStudentOnly ? <Navigate to="/learn" replace /> : <CourseDetailPage />} />
          <Route path="/teaching/courses/:courseId/studio" element={isStudentOnly ? <Navigate to="/learn" replace /> : <LessonStudioPage mode="COURSE" />} />
          <Route path="/teaching/lessons/:lessonId" element={isStudentOnly ? <Navigate to="/learn" replace /> : <LessonStudioPage mode="COURSE" />} />
          <Route path="/teaching/classes" element={isStudentOnly ? <Navigate to="/learn" replace /> : <ClassListPage />} />
          <Route path="/teaching/classes/:classId" element={isStudentOnly ? <Navigate to="/learn" replace /> : <ClassDetailPage />} />
          <Route path="/teaching/classes/:classId/studio" element={isStudentOnly ? <Navigate to="/learn" replace /> : <LessonStudioPage mode="CLASS" />} />
          <Route path="/teaching/classes/:classId/attendance" element={isStudentOnly ? <Navigate to="/learn" replace /> : <AttendancePage />} />
          <Route path="/teaching/classes/:classId/sessions/:sessionId/live" element={isStudentOnly ? <Navigate to="/learn" replace /> : <VirtualSessionPage />} />
          <Route path="/teaching/timetable" element={canCoordinateTraining ? <TimetablePage /> : <Navigate to={homePath} replace />} />
          <Route path="/teaching/schedule" element={isStudentOnly ? <Navigate to="/learn" replace /> : <SchedulePage />} />
          <Route path="/teaching/hours" element={isStudentOnly ? <Navigate to="/learn" replace /> : <TeachingHoursPage />} />
          <Route path="/teaching/intelligence" element={isStudentOnly ? <Navigate to="/learn/intelligence" replace /> : <LearningIntelligencePage staffMode />} />
          <Route path="/teaching-hours" element={<Navigate to="/teaching/hours" replace />} />

          {/* Cổng Học viên */}
          <Route path="/learn" element={<StudentHomePage />} />
          <Route path="/learn/intelligence" element={<LearningIntelligencePage />} />
          <Route path="/learn/exams/:examId/take" element={<StudentExamAttemptPage />} />
          <Route path="/learn/exams" element={<StudentExamsPage />} />
          <Route path="/learn/assignments" element={<StudentAssignmentsPage />} />
          <Route path="/learn/leave-requests" element={<StudentLeaveRequestsPage />} />
          <Route path="/learn/classes/:classId" element={<StudentClassPage />} />
          <Route path="/learn/classes/:classId/lessons/:lessonId" element={<StudentLessonPage />} />
          <Route path="/learn/schedule" element={<SchedulePage studentMode />} />

          {/* Quản trị hệ thống */}
          <Route path="/admin/centers" element={canManageCenters ? <TrainingCentersPage /> : <Navigate to={homePath} replace />} />
          <Route path="/admin/facilities" element={canManageFacilities ? <FacilitiesPage /> : <Navigate to={homePath} replace />} />
          <Route path="/admin/departments" element={canViewGovernance ? <DepartmentsPage /> : <Navigate to={homePath} replace />} />
          <Route path="/admin/accounts" element={canManageAccounts ? <AdminAccountsPage /> : <Navigate to={homePath} replace />} />
          <Route path="/admin/roles" element={canManageRoles ? <RbacRolesPage /> : <Navigate to={homePath} replace />} />
          <Route path="/admin/learning-intelligence" element={canManageLiSettings ? <LearningIntelligencePage staffMode initialSettingsOpen /> : <Navigate to={homePath} replace />} />
          <Route path="/admin/menus" element={isSuperAdmin ? <MenuManagementPage /> : <Navigate to={homePath} replace />} />

          <Route path="*" element={<Navigate to={homePath} replace />} />
        </Routes>
      </Suspense>
    </AppLayout>
  );
};
