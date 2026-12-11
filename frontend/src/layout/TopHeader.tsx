import React from 'react';
import { Link } from 'react-router-dom';
import { AuthenticatedUser } from '../api/elearningClient';
import { NotificationItem } from '../teaching/api';
import { IconHelpCircle, IconMenu, IconMessageSquare } from '../teaching/components/Icons';
import { ThemeMode, UserRole } from '../types/elearning';
import { NotificationDropdown } from './NotificationDropdown';
import { TopNavBar } from './TopNavBar';
import { UserProfileMenu } from './UserProfileMenu';

interface TopHeaderProps {
  headerRef: React.RefObject<HTMLElement>;
  homePath: string;
  user: AuthenticatedUser;
  theme: ThemeMode;
  pathname: string;
  search: string;
  mobileDrawerOpen: boolean;
  onToggleDrawer: () => void;
  onOpenHelp: () => void;
  showAiTrigger?: boolean;
  aiOpen?: boolean;
  onToggleAi?: () => void;
  notifications: NotificationItem[];
  unreadCount: number;
  onRefreshNotifications: () => void;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onChangeTheme: (next: ThemeMode) => void;
  onLogout: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  headerRef,
  homePath,
  user,
  theme,
  pathname,
  search,
  mobileDrawerOpen,
  onToggleDrawer,
  onOpenHelp,
  showAiTrigger = false,
  aiOpen = false,
  onToggleAi,
  notifications,
  unreadCount,
  onRefreshNotifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onChangeTheme,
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
          <TopNavBar roles={roles} pathname={pathname} search={search} />
        </div>

        <div className="saas-header__right">
          {showAiTrigger && onToggleAi && (
            <button
              type="button"
              className={`saas-icon-btn${aiOpen ? ' is-active' : ''}`}
              aria-label={aiOpen ? 'Đóng trợ lý AI' : 'Mở trợ lý AI'}
              aria-expanded={aiOpen}
              title={aiOpen ? 'Đóng trợ lý AI' : 'Trợ lý AI'}
              onClick={onToggleAi}
            >
              <IconMessageSquare size={18} />
            </button>
          )}

          <button
            type="button"
            className="saas-icon-btn"
            aria-label="Trung tâm hỗ trợ và phím tắt"
            onClick={onOpenHelp}
          >
            <IconHelpCircle size={19} />
          </button>

          <NotificationDropdown
            notifications={notifications}
            unreadCount={unreadCount}
            onRefresh={onRefreshNotifications}
            onMarkRead={onMarkNotificationRead}
            onMarkAllRead={onMarkAllNotificationsRead}
          />

          <UserProfileMenu
            user={user}
            theme={theme}
            onChangeTheme={onChangeTheme}
            onLogout={onLogout}
          />
        </div>
      </div>
    </header>
  );
};
