import React from 'react';
import { Link } from 'react-router-dom';
import { AuthenticatedUser } from '../api/elearningClient';
import { BrandLogo } from '../components/BrandLogo';
import { NotificationItem } from '../teaching/api';
import { IconHelpCircle, IconMenu } from '../teaching/components/Icons';
import { ThemeMode, UserRole } from '../types/elearning';
import { GlobalSearchTrigger } from './GlobalSearch';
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
  flushHidden: boolean;
  mobileDrawerOpen: boolean;
  onToggleDrawer: () => void;
  onOpenSearch: () => void;
  onOpenHelp: () => void;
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
  flushHidden,
  mobileDrawerOpen,
  onToggleDrawer,
  onOpenSearch,
  onOpenHelp,
  notifications,
  unreadCount,
  onRefreshNotifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onChangeTheme,
  onLogout,
}) => {
  const roles = user.roles as UserRole[];
  const hourNow = new Date().getHours();
  const timeGreeting = hourNow < 12 ? 'Chào buổi sáng' : hourNow < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';

  return (
    <header ref={headerRef} className="saas-header">
      <div className="saas-header__inner">
        <div className="saas-header__left">
          <button
            type="button"
            className={`saas-icon-btn saas-menu-toggle${flushHidden ? ' is-flush-visible' : ''}`}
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
            <BrandLogo size={34} wordmarkSize={18} />
          </Link>

          <span className="saas-header-greeting">
            {timeGreeting}, {user.full_name}
          </span>
        </div>

        <div className="saas-header__center">
          <GlobalSearchTrigger onOpen={onOpenSearch} />
        </div>

        <div className="saas-header__right">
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

      <TopNavBar roles={roles} pathname={pathname} search={search} hidden={flushHidden} />
    </header>
  );
};
