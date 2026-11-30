import type { NavItem, SimProvider } from '../registry-types';

/** Navigation entries for the F4 track. */
export const INTAKE_NAV: NavItem[] = [{ href: '/intake', label: 'Email and file intake', roles: ['LOAN_OFFICER', 'BRANCH_OFFICER'], group: 'Applications', icon: 'upload' }];
/** Simulated-provider switches for the F4 track (shown on the Simulated services page). Intake calls no external service. */
export const INTAKE_SIM_PROVIDERS: SimProvider[] = [];

export type IntakeRowStatus = 'CREATED' | 'DUPLICATE' | 'INVALID';
export interface IntakeBatch { id: string; filename: string; uploadedBy: { name: string }; totalRows: number; createdCount: number; duplicateCount: number; invalidCount: number; createdAt: string }
export interface IntakeRow {
  id: string; rowNumber: number; raw: string; status: IntakeRowStatus; errors: string[]; applicationId: string | null; applicationReference: string | null;
  parsed: { fullName: string; dateOfBirth: string; amountCentavos: string | null; tenorMonths: number | null; purpose: string } | null;
}
export interface IntakeBatchDetail { batch: IntakeBatch; rows: IntakeRow[] }

/** Mirrors the API cap so an oversized file is refused before upload. */
export const MAX_CSV_BYTES = 64 * 1024;
