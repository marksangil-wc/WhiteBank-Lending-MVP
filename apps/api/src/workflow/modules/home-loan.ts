import type { ApplicationStatus, Role } from '@whitebank/contracts';
import type { TransitionRule } from '../transition-types';

/** Status transitions owned by the F5 track, merged into TRANSITIONS. */
export const HOME_LOAN_TRANSITIONS: Record<string, TransitionRule> = {
  // Above every individual approver's authority → credit committee (PRD F5).
  'RECOMMENDED>COMMITTEE_REVIEW': { to: ['COMMITTEE_REVIEW'], by: ['APPROVER'] },
  'ESCALATED>COMMITTEE_REVIEW': { to: ['COMMITTEE_REVIEW'], by: ['APPROVER'] },
  // Set by the vote that reaches quorum.
  'COMMITTEE_REVIEW>APPROVED': { to: ['APPROVED'], by: ['APPROVER'] },
  'COMMITTEE_REVIEW>DECLINED': { to: ['DECLINED'], by: ['APPROVER'] },
};

/** Extra statuses each role may see for the F5 track, merged into VISIBLE_STATUSES. */
export const HOME_LOAN_VISIBILITY: Partial<Record<Role, ApplicationStatus[]>> = {
  LOAN_OFFICER: ['COMMITTEE_REVIEW'],
  BRANCH_OFFICER: ['COMMITTEE_REVIEW'],
  APPROVER: ['COMMITTEE_REVIEW'],
  CREDIT_RISK: ['COMMITTEE_REVIEW'],
  COMPLIANCE: ['COMMITTEE_REVIEW'],
};
