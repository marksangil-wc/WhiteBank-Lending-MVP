/** Ports owned by the F7 (collections) track. Both are SIMULATED in this MVP. */

/** One instalment as the core's servicing side sees it on a given as-of date. */
export interface ServicingLine {
  /** Schedule generation the line belongs to. */
  generation: number;
  seq: number;
  dueDate: string;
  principalCentavos: string;
  interestCentavos: string;
  totalCentavos: string;
  paidCentavos: string;
  /** PAID: settled; MISSED: due on or before as-of and not settled; UPCOMING: not yet due; CLOSED: replaced by a restructure. */
  status: 'PAID' | 'MISSED' | 'UPCOMING' | 'CLOSED';
}

export interface ServicingSnapshot {
  accountNumber: string;
  asOf: string;
  /** Schedule generation: 1 = as booked, +1 per restructure. */
  generation: number;
  lines: ServicingLine[];
}

export interface RestructureRequest {
  idempotencyKey: string;
  accountNumber: string;
  principalCentavos: string;
  annualRateBps: number;
  tenorMonths: number;
  firstDueDate: string;
}

export interface RestructureResult {
  accountNumber: string;
  generation: number;
  closedLines: ServicingLine[];
  newSchedule: Array<{ seq: number; dueDate: string; principalCentavos: string; interestCentavos: string; totalCentavos: string }>;
}

/** Core servicing feed: repayment records per booked loan, and re-booking a restructured schedule. */
export interface ServicingPort {
  asOf(): Promise<string>;
  snapshot(accountNumber: string): Promise<ServicingSnapshot>;
  /** Idempotent by key: the same key always returns the same result. */
  restructure(req: RestructureRequest): Promise<RestructureResult>;
}

export type ReminderChannel = 'SMS' | 'EMAIL' | 'LETTER';

export interface ReminderRequest { idempotencyKey: string; recipientRef: string; channel: ReminderChannel; template: string }
export interface ReminderResult { reference: string }

export interface RemindersPort {
  send(req: ReminderRequest): Promise<ReminderResult>;
}

export const SERVICING_PORT = Symbol('SERVICING_PORT');
export const REMINDERS_PORT = Symbol('REMINDERS_PORT');
