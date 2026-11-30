import { COLLECTIONS_NAV } from './modules/collections';
import { HOME_LOAN_NAV } from './modules/home-loan';
import { INTAKE_NAV } from './modules/intake';
import type { NavItem } from './registry-types';
import type { Role } from './session';

/** Core navigation. Tracks add theirs in lib/modules/* so they never edit this list. */
const CORE_NAV: NavItem[] = [
  { href: '/queue', label: 'Work queue', roles: 'ALL' },
  { href: '/applications/new', label: 'New application', roles: ['LOAN_OFFICER'] },
  { href: '/applications/new', label: 'Assisted application', roles: ['BRANCH_OFFICER'] },
  { href: '/rulesets', label: 'Rules and kill switch', roles: ['CREDIT_RISK'] },
  { href: '/compliance', label: 'AML escalations', roles: ['COMPLIANCE'] },
];
const FOOTER_NAV: NavItem[] = [{ href: '/simulation', label: 'Simulated services', roles: 'ALL' }];

export function navFor(role: Role): Array<{ href: string; label: string }> {
  return [...CORE_NAV, ...INTAKE_NAV, ...HOME_LOAN_NAV, ...COLLECTIONS_NAV, ...FOOTER_NAV]
    .filter((n) => n.roles === 'ALL' || n.roles.includes(role))
    .map(({ href, label }) => ({ href, label }));
}
