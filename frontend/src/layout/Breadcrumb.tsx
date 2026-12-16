import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { IconArrowLeft, IconChevronRight } from '../teaching/components/Icons';
import { UserRole } from '../types/elearning';
import { useBreadcrumbContext } from './BreadcrumbContext';
import { resolveBreadcrumbs, toCanonicalNavTarget } from './navigationConfig';

export const Breadcrumb: React.FC<{ roles: UserRole[] }> = ({ roles }) => {
  const location = useLocation();
  const { trail } = useBreadcrumbContext();
  const crumbs = resolveBreadcrumbs(location.pathname, location.search, roles, trail);

  if (crumbs.length === 0) {
    return null;
  }

  const currentCanonical = toCanonicalNavTarget(`${location.pathname}${location.search}`);
  const parentCrumbs = crumbs.slice(0, -1);
  let backCrumb: { label: string; to?: string } | undefined;
  for (let i = parentCrumbs.length - 1; i >= 0; i--) {
    const candidate = parentCrumbs[i];
    if (candidate?.to && toCanonicalNavTarget(candidate.to) !== currentCanonical) {
      backCrumb = candidate;
      break;
    }
  }

  return (
    <nav className="saas-breadcrumb" aria-label="Vị trí tab hiện tại">
      <div className="saas-breadcrumb__bar">
        {backCrumb?.to && (
          <Link
            to={backCrumb.to}
            className="saas-breadcrumb__back"
            aria-label={`Quay lại ${backCrumb.label}`}
            title={`Quay lại: ${backCrumb.label}`}
          >
            <IconArrowLeft size={13} />
          </Link>
        )}
        <ol className="saas-breadcrumb__list">
          {crumbs.map((crumb, idx) => {
            const isLast = idx === crumbs.length - 1;
            const canNavigate =
              !isLast && Boolean(crumb.to) && toCanonicalNavTarget(crumb.to!) !== currentCanonical;
            return (
              <li key={`${crumb.label}-${idx}`} className="saas-breadcrumb__item">
                {idx > 0 && (
                  <span className="saas-breadcrumb__sep" aria-hidden="true">
                    <IconChevronRight size={12} />
                  </span>
                )}
                {canNavigate ? (
                  <Link to={crumb.to!} className="saas-breadcrumb__link" title={crumb.label}>
                    {crumb.label}
                  </Link>
                ) : isLast ? (
                  <span className="saas-breadcrumb__current" aria-current="page" title={crumb.label}>
                    {crumb.label}
                  </span>
                ) : (
                  <span className="saas-breadcrumb__context" title={crumb.label}>
                    {crumb.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
};
