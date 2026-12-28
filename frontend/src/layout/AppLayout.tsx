import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AuthenticatedUser, getActiveWorkspaceId } from '../api/elearningClient';
import { MenuConfigItem, NotificationItem, learningIntelligenceApi, menusApi, teachingApi } from '../teaching/api';
import { personalApi } from '../personal/api';
import { UserRole } from '../types/elearning';
import { Breadcrumb } from './Breadcrumb';
import { BreadcrumbProvider } from './BreadcrumbContext';
import { GlobalSearchModal } from './GlobalSearch';
import { NavLayoutMode, NavVisibilityOptions, StudentNavClassOption } from './navigationConfig';
import { Sidebar } from './Sidebar';
import { TopHeader } from './TopHeader';

interface AppLayoutProps {
  user: AuthenticatedUser;
  onLogout: () => void;
  notifications: NotificationItem[];
  unreadCount: number;
  onRefreshNotifications: () => void;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  children: React.ReactNode;
}

const RAIL_STORAGE_KEY = 'lmsplus_sidebar_rail_v1';
const NAV_LAYOUT_STORAGE_KEY = 'lmsplus_nav_layout_v1';

function readInitialRail(): boolean {
  try {
    return localStorage.getItem(RAIL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function readInitialNavLayout(): NavLayoutMode | null {
  try {
    const val = localStorage.getItem(NAV_LAYOUT_STORAGE_KEY);
    return val === 'vertical' || val === 'horizontal' ? val : null;
  } catch {
    return null;
  }
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  user,
  onLogout,
  notifications,
  unreadCount,
  onRefreshNotifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  children,
}) => {
  const location = useLocation();
  const headerRef = useRef<HTMLElement>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState<boolean>(readInitialRail);
  const [navLayout, setNavLayout] = useState<NavLayoutMode | null>(readInitialNavLayout);
  const [searchOpen, setSearchOpen] = useState(false);

  const roles = ((user.effective_roles && user.effective_roles.length > 0 ? user.effective_roles : user.roles) || []) as UserRole[];
  const isStudentOnly = roles.includes('STUDENT') && roles.every((r) => r === 'STUDENT');
  const isPersonalOnly = roles.includes('PERSONAL_TEACHER') && roles.every((r) => r === 'PERSONAL_TEACHER');
  const isAdminRole = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
  const [showLearningIntelligence, setShowLearningIntelligence] = useState<boolean>(isAdminRole);
  const [menuConfig, setMenuConfig] = useState<MenuConfigItem[] | undefined>(undefined);
  const [studentClasses, setStudentClasses] = useState<StudentNavClassOption[]>([]);
  const [workspaceType, setWorkspaceType] = useState<'PERSONAL' | 'TEAM' | 'ORGANIZATION' | null>(
    () => (user.is_personal_teacher || isPersonalOnly ? 'PERSONAL' : null)
  );

  useEffect(() => {
    if (!roles.includes('STUDENT')) {
      setStudentClasses([]);
      return;
    }
    let alive = true;
    teachingApi
      .learnClasses()
      .then((res) => {
        if (!alive) return;
        setStudentClasses(
          (res.items || []).map((c) => ({
            id: c.id,
            code: c.code || '',
            title: c.title || c.code || 'Lớp học',
            subject: c.subject || null,
          }))
        );
      })
      .catch(() => {
        if (alive) setStudentClasses([]);
      });
    return () => {
      alive = false;
    };
  }, [user.id, roles.includes('STUDENT')]);

  useEffect(() => {
    let alive = true;
    const syncWorkspace = (ev?: Event) => {
      const detail = (ev as CustomEvent<{ workspaceId?: string | null; workspaceType?: string | null }> | undefined)?.detail;
      if (detail && detail.workspaceType) {
        const t = detail.workspaceType as 'PERSONAL' | 'TEAM' | 'ORGANIZATION';
        setWorkspaceType(t);
        return;
      }
      personalApi
        .listWorkspaces()
        .then((res) => {
          if (!alive) return;
          const activeId = getActiveWorkspaceId();
          const cur = (res.items || []).find((w) => w.id === activeId) || (res.items || [])[0] || null;
          setWorkspaceType(cur ? cur.workspace_type : null);
        })
        .catch(() => {
          if (alive) setWorkspaceType(null);
        });
    };
    syncWorkspace();
    window.addEventListener('lmsplus:workspace-changed', syncWorkspace);
    return () => {
      alive = false;
      window.removeEventListener('lmsplus:workspace-changed', syncWorkspace);
    };
  }, [user.id]);

  useEffect(() => {
    let alive = true;
    const checkAccess = () => {
      learningIntelligenceApi
        .access()
        .then((res) => {
          if (alive) setShowLearningIntelligence(Boolean(res.visible));
        })
        .catch(() => {
          if (alive) setShowLearningIntelligence(isAdminRole);
        });
    };
    const loadMenuConfig = () => {
      menusApi
        .effective()
        .then((res) => {
          if (alive) setMenuConfig(res.items || []);
        })
        .catch(() => {
          // fallback to defaults
        });
    };
    checkAccess();
    loadMenuConfig();
    window.addEventListener('lmsplus:li-access-changed', checkAccess);
    window.addEventListener('lmsplus:menu-config-changed', loadMenuConfig);
    return () => {
      alive = false;
      window.removeEventListener('lmsplus:li-access-changed', checkAccess);
      window.removeEventListener('lmsplus:menu-config-changed', loadMenuConfig);
    };
  }, [user.id, isAdminRole]);

  const navOptions: NavVisibilityOptions = {
    showLearningIntelligence,
    permissions: user.permissions,
    menuConfig,
    workspaceType,
    studentClasses,
  };
  const displayRoles = (user.roles || []) as UserRole[];
  const homePath = isStudentOnly ? '/learn' : '/teaching';
  const isFlushWorkspace =
    location.pathname.endsWith('/studio') ||
    location.pathname.startsWith('/teaching/lessons/') ||
    /^\/personal\/sessions\/[^/]+\/room$/.test(location.pathname);
  const isExamTakeMode =
    location.pathname.startsWith('/learn/exams/') && location.pathname.endsWith('/take');
  const isActiveNavShell = !isFlushWorkspace && !isExamTakeMode;
  const effectiveNavLayout: NavLayoutMode = navLayout ?? (isStudentOnly ? 'horizontal' : 'vertical');
  const isDesktopVertical = isActiveNavShell && effectiveNavLayout === 'vertical';
  const isDesktopHorizontal = isActiveNavShell && effectiveNavLayout === 'horizontal';

  const handleChangeNavLayout = (next: NavLayoutMode) => {
    setNavLayout(next);
    try {
      localStorage.setItem(NAV_LAYOUT_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(RAIL_STORAGE_KEY, railCollapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [railCollapsed]);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return undefined;
    const syncHeaderHeight = () => {
      const h = Math.max(56, Math.round(el.getBoundingClientRect().height));
      document.documentElement.style.setProperty('--app-header-h', `${h}px`);
    };
    syncHeaderHeight();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncHeaderHeight) : null;
    ro?.observe(el);
    window.addEventListener('resize', syncHeaderHeight);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncHeaderHeight);
    };
  }, [user.id, isFlushWorkspace, isExamTakeMode, effectiveNavLayout]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(min-width: 1025px)');
    const closeOnDesktop = () => {
      if (mq.matches) setMobileOpen(false);
    };
    closeOnDesktop();
    mq.addEventListener('change', closeOnDesktop);
    return () => mq.removeEventListener('change', closeOnDesktop);
  }, []);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape' && mobileOpen) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [mobileOpen]);

  const shellClass = [
    'saas-app-shell',
    isDesktopVertical ? 'has-desktop-sidebar' : '',
    isDesktopVertical && railCollapsed ? 'is-sidebar-rail' : '',
    isDesktopHorizontal ? 'has-horizontal-nav' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <BreadcrumbProvider>
      <div className={shellClass}>
        <TopHeader
          headerRef={headerRef}
          homePath={homePath}
          user={user}
          pathname={location.pathname}
          search={location.search}
          showDesktopNav={isDesktopHorizontal}
          navOptions={navOptions}
          canSwitchNavLayout={isActiveNavShell}
          navLayout={effectiveNavLayout}
          onChangeNavLayout={handleChangeNavLayout}
          railCollapsed={railCollapsed}
          onToggleRail={() => setRailCollapsed((v) => !v)}
          mobileDrawerOpen={mobileOpen}
          onToggleDrawer={() => setMobileOpen((v) => !v)}
          onOpenSearch={() => setSearchOpen(true)}
          notifications={notifications}
          unreadCount={unreadCount}
          onRefreshNotifications={onRefreshNotifications}
          onMarkNotificationRead={onMarkNotificationRead}
          onMarkAllNotificationsRead={onMarkAllNotificationsRead}
          onLogout={onLogout}
        />

        <div className="saas-shell-body">
          {!isExamTakeMode && (
            <Sidebar
              roles={roles}
              displayRoles={displayRoles}
              roleLabels={user.role_labels}
              tenantName={user.tenant?.short_name || user.tenant?.name || ''}
              pathname={location.pathname}
              search={location.search}
              navOptions={navOptions}
              desktopPersistent={isDesktopVertical}
              isRail={isDesktopVertical && railCollapsed}
              onToggleRail={isDesktopVertical ? () => setRailCollapsed((v) => !v) : undefined}
              onSwitchToHorizontal={isDesktopVertical ? () => handleChangeNavLayout('horizontal') : undefined}
              mobileOpen={mobileOpen}
              onCloseMobile={() => setMobileOpen(false)}
            />
          )}

          <div className="saas-content-col">
            {!isFlushWorkspace && <Breadcrumb roles={roles} />}
            <main className={isFlushWorkspace ? 'app-main app-main--flush' : 'app-main'}>
              {children}
            </main>
          </div>
        </div>

        <GlobalSearchModal
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          roles={roles}
          navOptions={navOptions}
        />
      </div>
    </BreadcrumbProvider>
  );
};
