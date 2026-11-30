import type { NavItem, SimProvider } from '../registry-types';

/** Navigation entries for the F7 track. */
export const COLLECTIONS_NAV: NavItem[] = [
  { href: '/collections', label: 'Collector queue', roles: ['COLLECTOR', 'LOAN_OFFICER', 'APPROVER', 'LOAN_OPERATIONS', 'COMPLIANCE'], group: 'Collections', icon: 'phone' },
  { href: '/collections/servicing', label: 'Servicing controls', roles: ['LOAN_OPERATIONS'], group: 'Demo', icon: 'refresh' },
];
/** Simulated-provider switches for the F7 track (shown on the Simulated services page). */
export const COLLECTIONS_SIM_PROVIDERS: SimProvider[] = [
  { key: 'servicing', name: 'Core servicing feed', note: 'Outage → the delinquency job and restructures change nothing; case pages say the feed is down. Timeout → a restructure is applied in the core but the reply is lost; retry with the same key rebooks once.' },
  { key: 'reminders', name: 'Reminder gateway (SMS / e-mail / letter)', note: 'Outage or timeout → reminders are logged as failed; the next run retries them.' },
];
