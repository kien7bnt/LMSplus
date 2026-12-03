import React, { useMemo } from 'react';
import { getRoleDisplayName } from '../components/elearning/AuthPage';
import { IconX } from '../teaching/components/Icons';
import { UserRole } from '../types/elearning';
import { getVisibleNavGroups } from './navigationConfig';
import { SidebarGroup } from './SidebarGroup';

interface SidebarProps {
  roles: UserRole[];
  displayRoles?: UserRole[];
  roleLabels?: Record<string, string>;
  pathname: string;
  search: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  roles,
  displayRoles,
  roleLabels,
  pathname,
  search,
  mobileOpen,
  onCloseMobile,
}) => {
  const groups = useMemo(() => getVisibleNavGroups(roles), [roles]);
  const shownRoles = displayRoles && displayRoles.length > 0 ? displayRoles : roles;
  const roleLabel = shownRoles.map((r) => getRoleDisplayName(r, roleLabels)).join(' · ');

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
        aria-hidden={!mobileOpen}
        className={`saas-sidebar saas-sidebar--drawer${mobileOpen ? ' is-mobile-open' : ''}`}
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
              isRail={false}
              onNavigate={onCloseMobile}
            />
          ))}
        </div>

        <div className="saas-sidebar-footer">
          <span className="saas-sidebar-footer__label">Vai trò đang dùng</span>
          <strong className="saas-sidebar-footer__value">{roleLabel}</strong>
        </div>
      </aside>
    </>
  );
};
