import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconChevronDown, NavIcon } from '../teaching/components/Icons';
import { UserRole } from '../types/elearning';
import { getTopNavEntries, isNavItemActive } from './navigationConfig';

interface TopNavBarProps {
  roles: UserRole[];
  pathname: string;
  search: string;
  hidden?: boolean;
}

/** Thanh menu ngang nằm gọn trên cùng 1 hàng TopHeader trên desktop (> 1024px) theo RBAC thực tế. */
export const TopNavBar: React.FC<TopNavBarProps> = ({ roles, pathname, search, hidden = false }) => {
  const navRef = useRef<HTMLElement>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const entries = useMemo(() => getTopNavEntries(roles), [roles]);

  useEffect(() => {
    setOpenMenuId(null);
  }, [pathname, search]);

  useEffect(() => {
    if (!openMenuId) return undefined;
    const onPointerDown = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  if (hidden || entries.length === 0) return null;

  const menuIndices = entries
    .map((e, idx) => (e.type === 'menu' ? idx : -1))
    .filter((idx) => idx >= 0);
  const lastMenuIndex = menuIndices.length > 0 ? menuIndices[menuIndices.length - 1] : -1;

  return (
    <nav ref={navRef} className="saas-topnav" aria-label="Điều hướng chính">
      <div className="saas-topnav__inner">
        {entries.map((entry, idx) => {
          if (entry.type === 'link') {
            const active = isNavItemActive(entry.item, pathname, search);
            return (
              <Link
                key={entry.id}
                to={entry.item.to}
                aria-current={active ? 'page' : undefined}
                className={`saas-topnav__link${active ? ' is-active' : ''}`}
              >
                <NavIcon name={entry.item.icon} size={17} />
                <span>{entry.item.label}</span>
              </Link>
            );
          }

          const isOpen = openMenuId === entry.id;
          const hasActiveChild = entry.items.some((item) => isNavItemActive(item, pathname, search));
          const alignRight = idx === lastMenuIndex && idx >= 3;

          return (
            <div key={entry.id} className="saas-topnav__menu">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                className={`saas-topnav__trigger${hasActiveChild ? ' is-active' : ''}${isOpen ? ' is-open' : ''}`}
                onClick={() => setOpenMenuId((prev) => (prev === entry.id ? null : entry.id))}
              >
                <NavIcon name={entry.icon} size={17} />
                <span>{entry.label}</span>
                <IconChevronDown size={14} className="saas-topnav__chevron" />
              </button>

              {isOpen && (
                <div
                  role="menu"
                  aria-label={entry.label}
                  className={`saas-topnav__dropdown${alignRight ? ' is-align-right' : ''}`}
                >
                  {entry.items.map((item) => {
                    const itemActive = isNavItemActive(item, pathname, search);
                    return (
                      <Link
                        key={item.id}
                        role="menuitem"
                        to={item.to}
                        aria-current={itemActive ? 'page' : undefined}
                        className={`saas-topnav__dropdown-item${itemActive ? ' is-active' : ''}`}
                        onClick={() => setOpenMenuId(null)}
                      >
                        <NavIcon name={item.icon} size={16} />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </nav>
  );
};
