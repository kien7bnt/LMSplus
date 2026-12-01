import React, { useMemo } from 'react';
import { ROLE_DISPLAY_LABELS } from '../components/elearning/AuthPage';
import { IconX } from '../teaching/components/Icons';
import { UserRole } from '../types/elearning';
import { getVisibleNavGroups } from './navigationConfig';
import { SidebarGroup } from './SidebarGroup';

interface SidebarProps {
  roles: UserRole[];
  pathname: string;
  search: string;
  collapsed: boolean;
  mobileOpen: boolean;
  flushHidden: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  roles,
  pathname,
  search,
  collapsed,
  mobileOpen,
  flushHidden,
  onCloseMobile,
}) => {
  const groups = useMemo(() => getVisibleNavGroups(roles), [roles]);

  const isRail = collapsed && !mobileOpen && !flushHidden;
  const roleLabel = roles.map((r) => ROLE_DISPLAY_LABELS[r] || r).join(' · ');

  return (
    <>
      {mobileOpen && (
        <div
          className="saas-sidebar-backdrop"
          aria-hidden="true"
          onClick={onCloseMobile}
        />
      )}
      <aside
        aria-label="Điều hướng phân hệ LMSPLUS"
        className={`saas-sidebar${flushHidden && !mobileOpen ? ' is-hidden' : isRail ? ' is-rail' : ''}${mobileOpen ? ' is-mobile-open' : ''}`}
      >
        <div className="saas-sidebar-mobile-head">
          <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>Danh mục nghiệp vụ</strong>
          <button
            type="button"
            className="saas-icon-btn"
            aria-label="Đóng thanh điều hướng"
            onClick={onCloseMobile}
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="saas-sidebar-scroll">
          {groups.map((group) => (
            <SidebarGroup
              key={group.id}
              group={group}
              pathname={pathname}
              search={search}
              isRail={isRail}
              onNavigate={mobileOpen ? onCloseMobile : undefined}
            />
          ))}
        </div>

        {!isRail && (
          <div className="saas-sidebar-footer">
            <span className="saas-sidebar-footer__label">Vai trò đang dùng</span>
            <strong className="saas-sidebar-footer__value">{roleLabel}</strong>
          </div>
        )}
      </aside>
    </>
  );
};
