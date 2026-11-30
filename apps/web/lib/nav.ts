import { COLLECTIONS_NAV } from './modules/collections';
import { HOME_LOAN_NAV } from './modules/home-loan';
import { INTAKE_NAV } from './modules/intake';
import { NAV_GROUPS, type NavGroup, type NavItem } from './registry-types';
import type { Role } from './session';

/** Core navigation. Tracks add theirs in lib/modules/* so they never edit this list. */
const CORE_NAV: NavItem[] = [
  { href: '/queue', label: 'Work queues', roles: 'ALL', group: 'My work', icon: 'inbox' },
  { href: '/sla', label: 'SLA watch', roles: ['LOAN_OFFICER', 'APPROVER', 'LOAN_OPERATIONS', 'COMPLIANCE', 'CREDIT_RISK'], group: 'My work', icon: 'clock' },
  { href: '/applications/new', label: 'New application', roles: ['LOAN_OFFICER'], group: 'Applications', icon: 'plus' },
  { href: '/applications/new', label: 'New assisted application', roles: ['BRANCH_OFFICER'], group: 'Applications', icon: 'plus' },
  { href: '/compliance', label: 'AML escalations', roles: ['COMPLIANCE'], group: 'Compliance', icon: 'shieldx' },
  { href: '/rulesets', label: 'Decisioning rules', roles: ['CREDIT_RISK'], group: 'Configuration', icon: 'sliders' },
];
const FOOTER_NAV: NavItem[] = [{ href: '/simulation', label: 'Simulated services', roles: 'ALL', group: 'Demo', icon: 'cpu' }];

export interface NavLink { href: string; label: string; icon: string; group: NavGroup }

export function navFor(role: Role): NavLink[] {
  return [...CORE_NAV, ...INTAKE_NAV, ...HOME_LOAN_NAV, ...COLLECTIONS_NAV, ...FOOTER_NAV]
    .filter((n) => n.roles === 'ALL' || n.roles.includes(role))
    .map(({ href, label, icon, group }) => ({ href, label, icon, group }));
}

/** The role's links grouped for the sidebar, groups in prototype order, empty groups left out. */
export function navGroupsFor(role: Role): Array<{ group: NavGroup; items: NavLink[] }> {
  const links = navFor(role);
  return NAV_GROUPS.map((group) => ({ group, items: links.filter((l) => l.group === group) })).filter((g) => g.items.length);
}

/** The nav entry a path belongs to (longest matching prefix), for the breadcrumb and the active link. */
export function activeLink(links: NavLink[], path: string): NavLink | undefined {
  return links.filter((l) => path === l.href || path.startsWith(l.href + '/')).sort((a, b) => b.href.length - a.href.length)[0];
}
