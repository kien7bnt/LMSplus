import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { IconChevronDown, NavIcon } from '../teaching/components/Icons';
import { UserRole } from '../types/elearning';
import { getTopNavEntries, isNavItemActive } from './navigationConfig';

interface TopNavBarProps {
  roles: UserRole[];
  pathname: string;
  search: string;
  hidden?: boolean;
  showLearningIntelligence?: boolean;
}

/** Thanh menu ngang trên desktop (> 1024px) theo RBAC thực tế; dropdown render qua portal tránh bị cắt viền. */
export const TopNavBar: React.FC<TopNavBarProps> = ({
  roles,
  pathname,
  search,
  hidden = false,
  showLearningIntelligence,
}) => {
  const navRef = useRef<HTMLElement>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number; minWidth: number } | null>(null);
  const entries = useMemo(
    () => getTopNavEntries(roles, { showLearningIntelligence }),
    [roles, showLearningIntelligence]
  );

  const updateDropdownPos = useCallback(() => {
    if (!openMenuId) {
      setDropdownPos(null);
      return;
    }
    const trigger = triggerRefs.current[openMenuId];
    if (!trigger) {
      setDropdownPos(null);
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const minWidth = Math.max(220, Math.round(rect.width));
    const measuredWidth = dropdownRef.current?.offsetWidth || Math.max(240, minWidth);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - measuredWidth - 12));
    const top = Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - 160));
    setDropdownPos({ top, left, minWidth });
  }, [openMenuId]);

  useEffect(() => {
    setOpenMenuId(null);
  }, [pathname, search]);

  useLayoutEffect(() => {
    if (!openMenuId) {
      setDropdownPos(null);
      return undefined;
    }
    updateDropdownPos();
    const rafId = window.requestAnimationFrame(updateDropdownPos);
    return () => window.cancelAnimationFrame(rafId);
  }, [openMenuId, updateDropdownPos]);

  useEffect(() => {
    if (!openMenuId) return undefined;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (navRef.current?.contains(target) || dropdownRef.current?.contains(target)) {
        return;
      }
      setOpenMenuId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updateDropdownPos);
    window.addEventListener('scroll', updateDropdownPos, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updateDropdownPos);
      window.removeEventListener('scroll', updateDropdownPos, true);
    };
  }, [openMenuId, updateDropdownPos]);

  if (hidden || entries.length === 0) return null;

  const openEntry = openMenuId
    ? entries.find((e): e is Extract<(typeof entries)[number], { type: 'menu' }> => e.type === 'menu' && e.id === openMenuId)
    : undefined;

  return (
    <nav ref={navRef} className="saas-topnav" aria-label="Điều hướng chính">
      <div className="saas-topnav__inner">
        {entries.map((entry) => {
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

          return (
            <div key={entry.id} className="saas-topnav__menu">
              <button
                ref={(el) => {
                  triggerRefs.current[entry.id] = el;
                }}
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
            </div>
          );
        })}
      </div>

      {openEntry &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dropdownRef}
            role="menu"
            aria-label={openEntry.label}
            className="saas-topnav__dropdown saas-topnav__dropdown--portal"
            style={
              dropdownPos
                ? { top: dropdownPos.top, left: dropdownPos.left, minWidth: dropdownPos.minWidth }
                : { top: 0, left: 0, visibility: 'hidden' }
            }
          >
            {openEntry.items.map((item) => {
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
          </div>,
          document.body
        )}
    </nav>
  );
};
