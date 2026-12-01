import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { NavIcon } from '../teaching/components/Icons';
import { isNavItemActive, NavItemConfig } from './navigationConfig';

interface SidebarItemProps {
  item: NavItemConfig;
  pathname: string;
  search: string;
  isRail: boolean;
  onNavigate?: () => void;
}

export const SidebarItem: React.FC<SidebarItemProps> = ({
  item,
  pathname,
  search,
  isRail,
  onNavigate,
}) => {
  const active = isNavItemActive(item, pathname, search);
  const [tooltipPos, setTooltipPos] = useState<{ top: number; left: number } | null>(null);

  const showRailTip = (el: HTMLElement) => {
    if (!isRail) return;
    const rect = el.getBoundingClientRect();
    setTooltipPos({ top: rect.top + rect.height / 2, left: rect.right + 10 });
  };
  const hideRailTip = () => {
    if (tooltipPos) setTooltipPos(null);
  };

  return (
    <div className="saas-sidebar-item-wrap">
      <div className={`saas-sidebar-row${active ? ' is-active' : ''}`}>
        <Link
          to={item.to}
          aria-label={item.label}
          aria-current={active ? 'page' : undefined}
          className={`saas-sidebar-item${active ? ' active' : ''}`}
          onClick={() => onNavigate?.()}
          onMouseEnter={(e) => showRailTip(e.currentTarget)}
          onMouseLeave={hideRailTip}
          onFocus={(e) => showRailTip(e.currentTarget)}
          onBlur={hideRailTip}
        >
          <span className="saas-sidebar-item__icon">
            <NavIcon name={item.icon} size={18} />
          </span>
          <span className="saas-sidebar-item__label">{item.label}</span>
        </Link>
      </div>

      {isRail && tooltipPos && (
        <div
          role="tooltip"
          className="saas-rail-tooltip"
          style={{ top: tooltipPos.top, left: tooltipPos.left }}
        >
          {item.label}
        </div>
      )}
    </div>
  );
};
