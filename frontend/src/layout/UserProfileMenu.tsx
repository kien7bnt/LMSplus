import React, { useEffect, useRef, useState } from 'react';
import { AuthenticatedUser, getActiveTenantId, setActiveTenantId } from '../api/elearningClient';
import { getRoleDisplayName } from '../components/elearning/AuthPage';
import { IconChevronDown, IconLogOut } from '../teaching/components/Icons';
import { Btn, SearchableSelect, SegmentedControl } from '../teaching/ui';
import { UserRole } from '../types/elearning';
import { NavLayoutMode } from './navigationConfig';

interface UserProfileMenuProps {
  user: AuthenticatedUser;
  canSwitchNavLayout?: boolean;
  navLayout?: NavLayoutMode;
  onChangeNavLayout?: (next: NavLayoutMode) => void;
  railCollapsed?: boolean;
  onToggleRail?: () => void;
  onLogout: () => void;
}

export const UserProfileMenu: React.FC<UserProfileMenuProps> = ({
  user,
  canSwitchNavLayout = false,
  navLayout = 'vertical',
  onChangeNavLayout,
  railCollapsed = false,
  onToggleRail,
  onLogout,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.('.t-select-popover')) return;
      if (wrapRef.current && !wrapRef.current.contains(target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const roles = (user.roles || []) as UserRole[];
  const primaryRole = getRoleDisplayName(roles[0], user.role_labels);
  const allRolesLabel = roles.map((r) => getRoleDisplayName(r, user.role_labels)).join(' · ');
  const nameWords = user.full_name.trim().split(/\s+/).filter(Boolean);
  const avatarChar = /quản\s*trị/i.test(user.full_name)
    ? 'QT'
    : (nameWords[nameWords.length - 1]?.slice(0, 1).toUpperCase() || 'U');

  return (
    <div ref={wrapRef} className="app-header__actions">
      <button
        type="button"
        className="user-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Tài khoản ${user.full_name} (${primaryRole})`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="saas-avatar" aria-hidden="true">
          {avatarChar}
        </span>
        <span className="user-menu-trigger__meta saas-user-meta">
          <span className="saas-user-meta__name">{user.full_name}</span>
          <span className="saas-user-meta__role">{primaryRole}</span>
        </span>
        <IconChevronDown size={15} />
      </button>

      {open && (
        <div role="menu" className="app-user-dropdown">
          <div style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: 12 }}>
            <strong style={{ display: 'block', fontSize: 15, overflowWrap: 'anywhere' }}>{user.full_name}</strong>
            <span style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary)', marginTop: 4, overflowWrap: 'anywhere' }}>
              {user.email}
            </span>
            <span className="tabular-nums" style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              {allRolesLabel}{user.code ? ` · Mã số ${user.code}` : ''}
            </span>
            {user.tenant?.name && (
              <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--brand-ink)', marginTop: 4 }}>
                {user.tenant.name}
              </span>
            )}
          </div>

          {(user.available_tenants?.length || 0) > 1 && (
            <div className="saas-nav-settings-block">
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                Trung tâm đào tạo
              </span>
              <SearchableSelect
                size="sm"
                searchable={(user.available_tenants?.length || 0) >= 6}
                ariaLabel="Chọn trung tâm đào tạo"
                value={getActiveTenantId() || user.tenant?.id || ''}
                onChange={(val) => {
                  setOpen(false);
                  if (val) setActiveTenantId(val, true);
                }}
                options={(user.available_tenants || []).map((t) => ({
                  value: t.id,
                  code: t.code,
                  label: t.name,
                }))}
              />
            </div>
          )}

          {canSwitchNavLayout && onChangeNavLayout && (
            <div className="saas-nav-settings-block">
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                Bố cục thanh điều hướng
              </span>
              <div className="trn-segmented--full-wrap">
                <SegmentedControl
                  size="sm"
                  ariaLabel="Chọn bố cục thanh điều hướng"
                  value={navLayout}
                  onChange={onChangeNavLayout}
                  options={[
                    { value: 'vertical', label: 'Menu dọc' },
                    { value: 'horizontal', label: 'Menu ngang' },
                  ]}
                />
              </div>
              {navLayout === 'vertical' && onToggleRail && (
                <div className="trn-segmented--full-wrap">
                  <SegmentedControl
                    size="sm"
                    ariaLabel="Độ rộng thanh menu dọc"
                    value={railCollapsed ? 'rail' : 'expanded'}
                    onChange={(val) => {
                      if ((val === 'rail') !== Boolean(railCollapsed)) onToggleRail();
                    }}
                    options={[
                      { value: 'expanded', label: 'Mở rộng' },
                      { value: 'rail', label: 'Thu gọn icon' },
                    ]}
                  />
                </div>
              )}
            </div>
          )}

          <Btn
            variant="danger"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            style={{ width: '100%' }}
          >
            <IconLogOut size={16} /> Đăng xuất
          </Btn>
        </div>
      )}
    </div>
  );
};
