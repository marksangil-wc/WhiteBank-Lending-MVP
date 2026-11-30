import type { NavItem, SimProvider } from '../registry-types';

/** Navigation entries for the F5 track (home loans open from the work queue like any case). */
export const HOME_LOAN_NAV: NavItem[] = [];
/** Simulated-provider switches for the F5 track (shown on the Simulated services page). */
export const HOME_LOAN_SIM_PROVIDERS: SimProvider[] = [
  { key: 'appraisal', name: 'Property appraisal', note: 'Outage or timeout when ordering an appraisal → nothing recorded; order it again. Submit needs an appraisal.' },
];
