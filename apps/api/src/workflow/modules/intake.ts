import type { ApplicationStatus, Role } from '@whitebank/contracts';
import type { TransitionRule } from '../transition-types';

/** Status transitions owned by the F4 track, merged into TRANSITIONS. */
export const INTAKE_TRANSITIONS: Record<string, TransitionRule> = {};

/** Extra statuses each role may see for the F4 track, merged into VISIBLE_STATUSES. */
export const INTAKE_VISIBILITY: Partial<Record<Role, ApplicationStatus[]>> = {};
