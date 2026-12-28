import React from 'react';
import { Link } from 'react-router-dom';
import { AuthenticatedUser } from '../api/elearningClient';
import { NotificationItem } from '../teaching/api';
import { IconMenu } from '../teaching/components/Icons';
import { UserRole } from '../types/elearning';
import { GlobalSearchTrigger } from './GlobalSearch';
import { NavLayoutMode, NavVisibilityOptions } from './navigationConfig';
import { NotificationDropdown } from './NotificationDropdown';
import { TopNavBar } from './TopNavBar';
import { UserProfileMenu } from './UserProfileMenu';
import { WorkspaceSwitcher } from '../personal/WorkspaceSwitcher';

interface TopHeaderProps {
  headerRef: React.RefObject<HTMLElement>;
  homePath: string;
  user: AuthenticatedUser;
  pathname: string;
  search: string;
  showDesktopNav?: boolean;
  navOptions?: NavVisibilityOptions;
  canSwitchNavLayout?: boolean;
  navLayout?: NavLayoutMode;
  onChangeNavLayout?: (next: NavLayoutMode) => void;
  railCollapsed?: boolean;
  onToggleRail?: () => void;
  mobileDrawerOpen: boolean;
  onToggleDrawer: () => void;
  onOpenSearch: () => void;
  notifications: NotificationItem[];
  unreadCount: number;
  onRefreshNotifications: () => void;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onLogout: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  headerRef,
  homePath,
  user,
  pathname,
  search,
  showDesktopNav = true,
  navOptions,
  canSwitchNavLayout = false,
  navLayout = 'vertical',
  onChangeNavLayout,
  railCollapsed = false,
  onToggleRail,
  mobileDrawerOpen,
  onToggleDrawer,
  onOpenSearch,
  notifications,
  unreadCount,
  onRefreshNotifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onLogout,
}) => {
  const roles = ((user.effective_roles && user.effective_roles.length > 0 ? user.effective_roles : user.roles) || []) as UserRole[];

  return (
    <header ref={headerRef} className="saas-header">
      <div className="saas-header__inner">
        <div className="saas-header__left">
          <button
            type="button"
            className="saas-icon-btn saas-menu-toggle"
            aria-label="Đóng mở thanh điều hướng"
            aria-expanded={mobileDrawerOpen}
            onClick={onToggleDrawer}
          >
            <IconMenu size={20} />
          </button>

          <Link
            to={homePath}
            aria-label="Về trang chủ LMSPLUS"
            className="app-header__brand"
          >
            <img
              src="/draw.png"
              alt="LMSPLUS"
              width={36}
              height={36}
              decoding="async"
              className="app-header__brand-logo"
            />
          </Link>
        </div>

        <div className="saas-header__center">
          {showDesktopNav ? (
            <TopNavBar
              roles={roles}
              pathname={pathname}
              search={search}
              navOptions={navOptions}
            />
          ) : null}
        </div>

        <div className="saas-header__right">
          <WorkspaceSwitcher />
          <GlobalSearchTrigger onOpen={onOpenSearch} />

          {showDesktopNav && canSwitchNavLayout && onChangeNavLayout && (
            <button
              type="button"
              className="saas-icon-btn saas-nav-mode-btn"
              onClick={() => onChangeNavLayout('vertical')}
              aria-label="Chuyển sang thanh menu dọc"
              title="Chuyển sang thanh menu dọc"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2.5" />
                <path d="M9 3v18" />
              </svg>
            </button>
          )}

          <NotificationDropdown
            notifications={notifications}
            unreadCount={unreadCount}
            onRefresh={onRefreshNotifications}
            onMarkRead={onMarkNotificationRead}
            onMarkAllRead={onMarkAllNotificationsRead}
          />

          <UserProfileMenu
            user={user}
            canSwitchNavLayout={canSwitchNavLayout}
            navLayout={navLayout}
            onChangeNavLayout={onChangeNavLayout}
            railCollapsed={railCollapsed}
            onToggleRail={onToggleRail}
            onLogout={onLogout}
          />
        </div>
      </div>
    </header>
  );
};
