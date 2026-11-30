import type { Role } from './session';

/** Sidebar groups, in display order (from the WhiteBank prototype). */
export const NAV_GROUPS = ['My work', 'Applications', 'Collections', 'Compliance', 'Configuration', 'Demo'] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export interface NavItem { href: string; label: string; roles: Role[] | 'ALL'; group: NavGroup; icon: string }
export interface SimProvider { key: string; name: string; note: string }
