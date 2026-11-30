import { describe, expect, it } from 'vitest';
import { activeLink, navFor, navGroupsFor } from './nav';
import { NAV_GROUPS } from './registry-types';

describe('navGroupsFor', () => {
  it('groups a role\'s links in prototype order and drops empty groups', () => {
    const groups = navGroupsFor('LOAN_OFFICER').map((g) => g.group);
    expect(groups).toEqual(['My work', 'Applications', 'Collections', 'Demo']);
    expect(groups).toEqual(NAV_GROUPS.filter((g) => groups.includes(g)));
  });

  it('gives each role only its own entries', () => {
    expect(navFor('BRANCH_OFFICER').map((l) => l.label)).toContain('New assisted application');
    expect(navFor('BRANCH_OFFICER').map((l) => l.label)).not.toContain('New application');
    expect(navFor('CREDIT_RISK').map((l) => l.href)).toContain('/rulesets');
    expect(navFor('COLLECTOR').map((l) => l.href)).not.toContain('/sla');
    expect(navFor('LOAN_OPERATIONS').map((l) => l.href)).toContain('/collections/servicing');
  });
});

describe('activeLink', () => {
  const links = navFor('LOAN_OPERATIONS');
  it('picks the longest matching prefix', () => {
    expect(activeLink(links, '/collections/servicing')?.label).toBe('Servicing controls');
    expect(activeLink(links, '/collections/abc')?.label).toBe('Collector queue');
  });
  it('returns nothing for a page outside the nav', () => {
    expect(activeLink(links, '/applications/123')).toBeUndefined();
  });
});
