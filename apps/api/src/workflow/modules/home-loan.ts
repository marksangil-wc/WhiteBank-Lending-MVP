import type { ApplicationStatus, Role } from '@whitebank/contracts';
import type { TransitionRule } from '../transition-types';

/** Status transitions owned by the F5 track, merged into TRANSITIONS. */
export const HOME_LOAN_TRANSITIONS: Record<string, TransitionRule> = {};

/** Extra statuses each role may see for the F5 track, merged into VISIBLE_STATUSES. */
export const HOME_LOAN_VISIBILITY: Partial<Record<Role, ApplicationStatus[]>> = {};
