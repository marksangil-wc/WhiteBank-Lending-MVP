import type { ApplicationStatus, Role } from '@whitebank/contracts';
import { COLLECTIONS_TRANSITIONS, COLLECTIONS_VISIBILITY } from './modules/collections';
import { HOME_LOAN_TRANSITIONS, HOME_LOAN_VISIBILITY } from './modules/home-loan';
import { INTAKE_TRANSITIONS, INTAKE_VISIBILITY } from './modules/intake';
import type { TransitionRule } from './transition-types';

export type Actor = { id: string; role: Role; name: string } | 'SYSTEM';

/** Core transitions. Tracks add theirs in workflow/modules/* so they never edit this table. */
const CORE_TRANSITIONS: Record<string, TransitionRule> = {
  'DRAFT>SUBMITTED': { to: ['SUBMITTED'], by: ['LOAN_OFFICER', 'BRANCH_OFFICER'] },
  'DRAFT>WITHDRAWN': { to: ['WITHDRAWN'], by: ['LOAN_OFFICER', 'BRANCH_OFFICER'] },
  'SUBMITTED>AUTO_APPROVED': { to: ['AUTO_APPROVED'], by: ['SYSTEM'] },
  'SUBMITTED>AUTO_DECLINED': { to: ['AUTO_DECLINED'], by: ['SYSTEM'] },
  'SUBMITTED>REFERRED': { to: ['REFERRED'], by: ['SYSTEM'] },
  'REFERRED>INFO_REQUESTED': { to: ['INFO_REQUESTED'], by: ['LOAN_OFFICER'] },
  'INFO_REQUESTED>REFERRED': { to: ['REFERRED'], by: ['LOAN_OFFICER'] },
  'INFO_REQUESTED>WITHDRAWN': { to: ['WITHDRAWN'], by: ['LOAN_OFFICER'] }, // borrower never sent the documents
  'REFERRED>RECOMMENDED': { to: ['RECOMMENDED'], by: ['LOAN_OFFICER'] },
  'AUTO_DECLINED>RECOMMENDED': { to: ['RECOMMENDED'], by: ['LOAN_OFFICER'] }, // override, needs a reason
  'REFERRED>WITHDRAWN': { to: ['WITHDRAWN'], by: ['LOAN_OFFICER'] },
  'RECOMMENDED>APPROVED': { to: ['APPROVED'], by: ['APPROVER'] },
  'RECOMMENDED>DECLINED': { to: ['DECLINED'], by: ['APPROVER'] },
  'RECOMMENDED>ESCALATED': { to: ['ESCALATED'], by: ['APPROVER'] },
  'ESCALATED>APPROVED': { to: ['APPROVED'], by: ['APPROVER'] },
  'ESCALATED>DECLINED': { to: ['DECLINED'], by: ['APPROVER'] },
  'AUTO_APPROVED>OFFER_ACCEPTED': { to: ['OFFER_ACCEPTED'], by: ['LOAN_OFFICER'] },
  'APPROVED>OFFER_ACCEPTED': { to: ['OFFER_ACCEPTED'], by: ['LOAN_OFFICER'] },
  'OFFER_ACCEPTED>BOOKING_PENDING': { to: ['BOOKING_PENDING'], by: ['LOAN_OPERATIONS'] },
  'BOOKING_PENDING>BOOKED': { to: ['BOOKED'], by: ['LOAN_OPERATIONS'] },
  'BOOKED>DISBURSED': { to: ['DISBURSED'], by: ['LOAN_OPERATIONS'] },
};

/** Allowed transitions and who may trigger each. The single source of truth for status changes. */
export const TRANSITIONS: Record<string, TransitionRule> = { ...CORE_TRANSITIONS, ...INTAKE_TRANSITIONS, ...HOME_LOAN_TRANSITIONS, ...COLLECTIONS_TRANSITIONS };

export function canTransition(from: ApplicationStatus, to: ApplicationStatus, actor: Actor): boolean {
  const rule = TRANSITIONS[`${from}>${to}`];
  if (!rule) return false;
  return rule.by.includes(actor === 'SYSTEM' ? 'SYSTEM' : actor.role);
}

/**
 * Which statuses each role may see. Loan officers work as one team queue (as in the prototype), so they see
 * every status; approvers and operations see only the stages they act on. Out-of-role cases return 404.
 */
const CORE_VISIBILITY: Record<Role, ApplicationStatus[]> = {
  LOAN_OFFICER: ['DRAFT', 'SUBMITTED', 'REFERRED', 'INFO_REQUESTED', 'RECOMMENDED', 'AUTO_APPROVED', 'AUTO_DECLINED', 'APPROVED', 'DECLINED', 'ESCALATED', 'WITHDRAWN', 'OFFER_ACCEPTED', 'BOOKING_PENDING', 'BOOKED', 'DISBURSED'],
  // Branch officers capture assisted applications and follow them through the decision; review belongs to loan officers.
  BRANCH_OFFICER: ['DRAFT', 'SUBMITTED', 'REFERRED', 'INFO_REQUESTED', 'RECOMMENDED', 'AUTO_APPROVED', 'AUTO_DECLINED', 'APPROVED', 'DECLINED', 'ESCALATED', 'WITHDRAWN'],
  APPROVER: ['RECOMMENDED', 'ESCALATED', 'APPROVED', 'DECLINED'],
  LOAN_OPERATIONS: ['OFFER_ACCEPTED', 'BOOKING_PENDING', 'BOOKED', 'DISBURSED'],
  // Credit risk sees decisions to judge rule changes; it never acts on a case.
  CREDIT_RISK: ['SUBMITTED', 'REFERRED', 'INFO_REQUESTED', 'RECOMMENDED', 'AUTO_APPROVED', 'AUTO_DECLINED', 'APPROVED', 'DECLINED', 'ESCALATED', 'OFFER_ACCEPTED', 'BOOKING_PENDING', 'BOOKED', 'DISBURSED'],
  // Compliance / audit: read-only across every case (PRD §5). No route lets this role act on a case.
  COMPLIANCE: ['DRAFT', 'SUBMITTED', 'REFERRED', 'INFO_REQUESTED', 'RECOMMENDED', 'AUTO_APPROVED', 'AUTO_DECLINED', 'APPROVED', 'DECLINED', 'ESCALATED', 'WITHDRAWN', 'OFFER_ACCEPTED', 'BOOKING_PENDING', 'BOOKED', 'DISBURSED'],
  // Collectors work booked loans (F7); their case access is added by the collections track.
  COLLECTOR: [],
};

/** Core visibility plus each track's additions (workflow/modules/*). */
export const VISIBLE_STATUSES: Record<Role, ApplicationStatus[]> = mergeVisibility(CORE_VISIBILITY, [INTAKE_VISIBILITY, HOME_LOAN_VISIBILITY, COLLECTIONS_VISIBILITY]);

function mergeVisibility(base: Record<Role, ApplicationStatus[]>, extras: Array<Partial<Record<Role, ApplicationStatus[]>>>) {
  const out = Object.fromEntries(Object.entries(base).map(([r, s]) => [r, [...s]])) as Record<Role, ApplicationStatus[]>;
  for (const extra of extras) {
    for (const [role, statuses] of Object.entries(extra) as Array<[Role, ApplicationStatus[]]>) {
      out[role] = [...new Set([...out[role], ...statuses])];
    }
  }
  return out;
}
