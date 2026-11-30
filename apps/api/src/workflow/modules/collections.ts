import type { ApplicationStatus, Role } from '@whitebank/contracts';
import type { TransitionRule } from '../transition-types';

/** Status transitions owned by the F7 track, merged into TRANSITIONS. */
export const COLLECTIONS_TRANSITIONS: Record<string, TransitionRule> = {};

/** Extra statuses each role may see for the F7 track, merged into VISIBLE_STATUSES. */
export const COLLECTIONS_VISIBILITY: Partial<Record<Role, ApplicationStatus[]>> = {};
