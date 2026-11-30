import type { ApplicationStatus, Role } from '@whitebank/contracts';

export interface TransitionRule { to: ApplicationStatus[]; by: Array<Role | 'SYSTEM'> }
