/** Types and helpers for the F7 (collections) pages. Money stays in centavo strings. */
export type Bucket = '1-30' | '31-60' | '61-90' | '90+';
export type CaseStatus = 'OPEN' | 'CURED' | 'RESTRUCTURED' | 'WRITTEN_OFF';

export interface CollectionCase {
  id: string; applicationId: string; accountNumber: string; borrowerName: string; status: CaseStatus; dpd: number; bucket: Bucket | null;
  overdueCentavos: string; outstandingPrincipalCentavos: string; asOf: string; nextAction?: string;
}
export interface SLine { generation?: number; seq: number; dueDate: string; principalCentavos: string; interestCentavos: string; totalCentavos: string; paidCentavos?: string; status?: 'PAID' | 'MISSED' | 'UPCOMING' | 'CLOSED' }
export interface Snapshot { accountNumber: string; asOf: string; generation: number; lines: SLine[] }
export interface CaseAction { id: string; type: 'CALL' | 'PROMISE_TO_PAY' | 'NOTE'; outcome: string | null; promiseAmountCentavos: string | null; promiseDate: string | null; note: string | null; actorName: string; occurredAt: string }
export interface Reminder { id: string; channel: string; template: string; bucket: Bucket; sentOn: string; status: 'SENT' | 'FAILED'; reference: string | null; error: string | null; attempts: number }
export interface Proposal { id: string; status: 'PENDING' | 'REJECTED' | 'BOOKED'; principalCentavos: string; tenorMonths: number; annualRateBps: number; firstDueDate: string; reason: string; proposedById: string; proposedByName: string; decidedByName: string | null; decisionNote: string | null; generation: number | null; newSchedule: SLine[] | null; closedLines: SLine[] | null; createdAt: string }
export interface WriteOff { id: string; status: 'RECOMMENDED' | 'APPROVED' | 'REJECTED'; amountCentavos: string; reason: string; recommendedById: string; recommendedByName: string; decidedByName: string | null; decisionNote: string | null; createdAt: string }
export interface Recovery { id: string; amountCentavos: string; receivedOn: string; note: string | null; recordedByName: string }
export interface CaseDetail {
  case: CollectionCase;
  loan: { accountNumber: string; principalCentavos: string; annualRateBps: number; tenorMonths: number };
  servicing: Snapshot | null; servicingError: string | null;
  totals: { dpd: number; bucket: Bucket | null; overdueCentavos: string; outstandingPrincipalCentavos: string; arrearsInterestCentavos: string } | null;
  contact: { withinHours: boolean; callsToday: number; maxCallsPerDay: number; hours: string };
  actions: CaseAction[]; reminders: Reminder[]; proposals: Proposal[]; writeOffs: WriteOff[]; recoveries: Recovery[];
  activity: Array<{ id: string; actorLabel: string; action: string; payload: Record<string, unknown>; createdAt: string }>;
}

export const CASE_STATUS_LABEL: Record<CaseStatus, string> = { OPEN: 'Open', CURED: 'Cured', RESTRUCTURED: 'Restructured', WRITTEN_OFF: 'Written off' };
export const BUCKET_STYLE: Record<Bucket, string> = {
  '1-30': 'bg-amber-50 text-amber-800', '31-60': 'bg-orange-100 text-orange-800', '61-90': 'bg-red-50 text-red-700', '90+': 'bg-red-100 text-red-900',
};
export const bps = (n: number) => `${(n / 100).toFixed(2)}% p.a.`;
