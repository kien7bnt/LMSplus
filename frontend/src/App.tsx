import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthenticatedUser, apiLogout, getSavedAuthUser, syncSavedAuthUser } from './api/elearningClient';
import { AuthPage } from './components/elearning/AuthPage';
import { AppLayout } from './layout/AppLayout';
import { masterApi, NotificationItem, teachingApi } from './teaching/api';
import { Loading, useToast } from './teaching/ui';
import { ThemeMode, UserRole } from './types/elearning';

const AdminAccountsPage = lazy(() => import('./teaching/pages/account/AdminAccountsPage').then((m) => ({ default: m.AdminAccountsPage })));
const RbacRolesPage = lazy(() => import('./teaching/pages/account/RbacRolesPage').then((m) => ({ default: m.RbacRolesPage })));
const DepartmentsPage = lazy(() => import('./teaching/pages/account/DepartmentsPage').then((m) => ({ default: m.DepartmentsPage })));
const LearningIntelligenceAdminPage = lazy(() => import('./teaching/pages/LearningIntelligenceAdminPage').then((m) => ({ default: m.LearningIntelligenceAdminPage })));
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
const AdaptivePracticePage = lazy(() => import('./teaching/pages/student/AdaptivePracticePage').then((m) => ({ default: m.AdaptivePracticePage })));
const TeachingDashboard = lazy(() => import('./teaching/pages/dashboard/TeachingDashboard').then((m) => ({ default: m.TeachingDashboard })));
const VirtualSessionPage = lazy(() => import('./teaching/pages/schedule/VirtualSessionPage').then((m) => ({ default: m.VirtualSessionPage })));
const LessonStudioPage = lazy(() => import('./teaching/studio/LessonStudioPage').then((m) => ({ default: m.LessonStudioPage })));

const THEME_STORAGE_KEY = 'lmsplus_theme_v1';

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'airbnb-light' || saved === 'cinema-dark' || saved === 'babu-academy') return saved;
  } catch {
    // ignore storage errors
  }
  return 'airbnb-light';
}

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

  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [currentUser, setCurrentUser] = useState<AuthenticatedUser | null>(getSavedAuthUser);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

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
            effective_roles: res.user.effective_roles,
            role_labels: res.user.role_labels,
            permissions: res.user.permissions,
            department_id: res.user.department_id,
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

  if (!currentUser) {
    return (
      <AuthPage
        onAuthSuccess={(user, msg) => {
          setCurrentUser(user);
          toast({ tone: 'success', title: msg });
          const eff = (user.effective_roles && user.effective_roles.length > 0 ? user.effective_roles : user.roles) || [];
          const studentOnly = eff.includes('STUDENT') && eff.every((r) => r === 'STUDENT');
          navigate(studentOnly ? '/learn' : '/teaching', { replace: true });
        }}
      />
    );
  }

  const roles = ((currentUser.effective_roles && currentUser.effective_roles.length > 0 ? currentUser.effective_roles : currentUser.roles) || []) as UserRole[];
  const isStudentOnly = roles.includes('STUDENT') && roles.every((r) => r === 'STUDENT');
  const isAdmin = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
  const isStaff = roles.includes('ACADEMIC_STAFF');
  const isHod = roles.includes('HEAD_OF_DEPARTMENT');
  const isInstructor = roles.includes('INSTRUCTOR');
  const canViewGovernance = isAdmin || isStaff || isHod;
  const canCoordinateTraining = isAdmin || isStaff || isHod;
  const canReviewLeaves = isAdmin || isStaff || isHod || isInstructor;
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
      theme={theme}
      onChangeTheme={setTheme}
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
          <Route path="/teaching" element={isStudentOnly ? <Navigate to="/learn" replace /> : <TeachingDashboard />} />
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
          <Route path="/teaching-hours" element={<Navigate to="/teaching/hours" replace />} />

          {/* Cổng Học viên */}
          <Route path="/learn" element={<StudentHomePage />} />
          <Route path="/learn/exams/:examId/take" element={<StudentExamAttemptPage />} />
          <Route path="/learn/exams" element={<StudentExamsPage />} />
          <Route path="/learn/assignments" element={<StudentAssignmentsPage />} />
          <Route path="/learn/leave-requests" element={<StudentLeaveRequestsPage />} />
          <Route path="/learn/classes/:classId" element={<StudentClassPage />} />
          <Route path="/learn/classes/:classId/lessons/:lessonId" element={<StudentLessonPage />} />
          <Route path="/learn/classes/:classId/practice/:sessionId" element={<AdaptivePracticePage />} />
          <Route path="/learn/schedule" element={<SchedulePage studentMode />} />

          {/* Quản trị hệ thống */}
          <Route path="/admin/departments" element={canViewGovernance ? <DepartmentsPage /> : <Navigate to={homePath} replace />} />
          <Route path="/admin/accounts" element={canViewGovernance ? <AdminAccountsPage /> : <Navigate to={homePath} replace />} />
          <Route path="/admin/roles" element={canViewGovernance ? <RbacRolesPage /> : <Navigate to={homePath} replace />} />
          <Route path="/admin/learning-intelligence" element={canViewGovernance ? <LearningIntelligenceAdminPage /> : <Navigate to={homePath} replace />} />

          <Route path="*" element={<Navigate to={homePath} replace />} />
        </Routes>
      </Suspense>
    </AppLayout>
  );
};
