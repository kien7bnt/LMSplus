import React, { useMemo } from 'react';
import { getRoleDisplayName } from '../components/elearning/AuthPage';
import { IconArrowLeft, IconChevronRight, IconX } from '../teaching/components/Icons';
import { UserRole } from '../types/elearning';
import { getVisibleNavGroups } from './navigationConfig';
import { SidebarGroup } from './SidebarGroup';

interface SidebarProps {
  roles: UserRole[];
  displayRoles?: UserRole[];
  roleLabels?: Record<string, string>;
  tenantName?: string;
  pathname: string;
  search: string;
  desktopPersistent?: boolean;
  showLearningIntelligence?: boolean;
  isRail?: boolean;
  onToggleRail?: () => void;
  onSwitchToHorizontal?: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  roles,
  displayRoles,
  roleLabels,
  tenantName,
  pathname,
  search,
  desktopPersistent = false,
  showLearningIntelligence,
  isRail = false,
  onToggleRail,
  onSwitchToHorizontal,
  mobileOpen,
  onCloseMobile,
}) => {
  const groups = useMemo(
    () => getVisibleNavGroups(roles, { showLearningIntelligence }),
    [roles, showLearningIntelligence]
  );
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
        aria-hidden={!desktopPersistent && !mobileOpen ? true : undefined}
        className={`saas-sidebar saas-sidebar--drawer${isRail ? ' is-rail' : ''}${mobileOpen ? ' is-mobile-open' : ''}`}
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

        {onToggleRail && (
          <div className="saas-sidebar-desktop-head">
            <span className="saas-sidebar-desktop-head__title">Điều hướng</span>
            <div className="saas-sidebar-desktop-head__actions">
              {onSwitchToHorizontal && (
                <button
                  type="button"
                  className="saas-icon-btn"
                  aria-label="Chuyển sang thanh menu ngang"
                  title="Chuyển sang thanh menu ngang"
                  onClick={onSwitchToHorizontal}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="2.5" />
                    <path d="M3 9h18" />
                  </svg>
                </button>
              )}
              <button
                type="button"
                className="saas-icon-btn"
                aria-label={isRail ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
                title={isRail ? 'Mở rộng thanh điều hướng' : 'Thu gọn thành thanh biểu tượng'}
                onClick={onToggleRail}
              >
                {isRail ? <IconChevronRight size={16} /> : <IconArrowLeft size={16} />}
              </button>
            </div>
          </div>
        )}

        <div className="saas-sidebar-scroll">
          {groups.map((group) => (
            <SidebarGroup
              key={group.id}
              group={group}
              pathname={pathname}
              search={search}
              isRail={isRail}
              onNavigate={onCloseMobile}
            />
          ))}
        </div>

        <div className="saas-sidebar-footer">
          {tenantName ? (
            <>
              <span className="saas-sidebar-footer__label">Trung tâm · Vai trò</span>
              <strong className="saas-sidebar-footer__value" title={`${tenantName} · ${roleLabel}`}>
                {tenantName}
              </strong>
              <span className="saas-sidebar-footer__sub" title={roleLabel}>{roleLabel}</span>
            </>
          ) : (
            <>
              <span className="saas-sidebar-footer__label">Vai trò đang dùng</span>
              <strong className="saas-sidebar-footer__value" title={roleLabel}>{roleLabel}</strong>
            </>
          )}
        </div>
      </aside>
    </>
  );
};
