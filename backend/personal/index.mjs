/**
 * LMSPLUS Personal Teaching Router Entry (`backend/personal/index.mjs`)
 */

import { registerWorkspaceRoutes } from './workspaces.mjs';
import { registerPersonalLessonRoutes } from './lessons.mjs';
import { registerPersonalSessionRoutes } from './sessions.mjs';
import { registerPersonalStudentRoutes } from './studentsAndGroups.mjs';
import { registerPersonalIntelligenceRoutes } from './intelligence.mjs';
import { registerPersonalDashboardRoutes } from './dashboard.mjs';
import { registerPersonalCatalogRoutes } from './catalog.mjs';

export function registerPersonalTeachingRoutes(route) {
  registerWorkspaceRoutes(route);
  registerPersonalLessonRoutes(route);
  registerPersonalSessionRoutes(route);
  registerPersonalStudentRoutes(route);
  registerPersonalIntelligenceRoutes(route);
  registerPersonalDashboardRoutes(route);
  registerPersonalCatalogRoutes(route);
}
