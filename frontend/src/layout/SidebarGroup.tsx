import React from 'react';
import { NavGroupConfig } from './navigationConfig';
import { SidebarItem } from './SidebarItem';

interface SidebarGroupProps {
  group: NavGroupConfig;
  pathname: string;
  search: string;
  isRail: boolean;
  onNavigate?: () => void;
}

export const SidebarGroup: React.FC<SidebarGroupProps> = ({
  group,
  pathname,
  search,
  isRail,
  onNavigate,
}) => (
  <section className="saas-sidebar-group" aria-label={group.title}>
    {isRail ? (
      <div className="saas-sidebar-group__divider" aria-hidden="true" />
    ) : (
      <div className="saas-sidebar-group__label">{group.title}</div>
    )}

    <div className="saas-sidebar-group__list">
      {group.items.map((item) => (
        <SidebarItem
          key={item.id}
          item={item}
          pathname={pathname}
          search={search}
          isRail={isRail}
          onNavigate={onNavigate}
        />
      ))}
    </div>
  </section>
);
