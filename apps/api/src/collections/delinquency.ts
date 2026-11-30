import type { ServicingLine, ServicingSnapshot } from '@whitebank/contracts';
import type { Bucket } from '../entities/modules/collections';

/** Delinquency buckets (PRD CLX-001): 1–30, 31–60, 61–90 and 90+ (91 days or more). 0 DPD is current. */
export function bucketFor(dpd: number): Bucket | null {
  if (!Number.isInteger(dpd) || dpd < 0) throw new RangeError('dpd must be a non-negative integer');
  if (dpd === 0) return null;
  if (dpd <= 30) return '1-30';
  if (dpd <= 60) return '31-60';
  if (dpd <= 90) return '61-90';
  return '90+';
}

/** Whole calendar days from `from` to `to` (YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Principal still owed on a line: payments go to interest first, then principal. */
export function principalOwed(l: ServicingLine): bigint {
  if (l.status === 'PAID' || l.status === 'CLOSED') return 0n;
  const paidToPrincipal = BigInt(l.paidCentavos) - BigInt(l.interestCentavos);
  return BigInt(l.principalCentavos) - (paidToPrincipal > 0n ? paidToPrincipal : 0n);
}

/** Interest still owed on a missed line. */
export function arrearsInterest(l: ServicingLine): bigint {
  if (l.status !== 'MISSED') return 0n;
  const owed = BigInt(l.interestCentavos) - BigInt(l.paidCentavos);
  return owed > 0n ? owed : 0n;
}

export interface Delinquency {
  dpd: number; bucket: Bucket | null; overdueCentavos: bigint; outstandingPrincipalCentavos: bigint; arrearsInterestCentavos: bigint;
}

/** Days past due run from the oldest missed instalment's due date to the as-of date. */
export function assess(s: ServicingSnapshot): Delinquency {
  const live = s.lines.filter((l) => l.status !== 'CLOSED');
  const missed = live.filter((l) => l.status === 'MISSED').sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const dpd = missed.length ? daysBetween(missed[0].dueDate, s.asOf) : 0;
  return {
    dpd,
    bucket: bucketFor(dpd),
    overdueCentavos: missed.reduce((a, l) => a + BigInt(l.totalCentavos) - BigInt(l.paidCentavos), 0n),
    outstandingPrincipalCentavos: live.reduce((a, l) => a + principalOwed(l), 0n),
    arrearsInterestCentavos: missed.reduce((a, l) => a + arrearsInterest(l), 0n),
  };
}

/** Reminder strategy per bucket: firmer channels and wording as the loan ages. */
export const REMINDER_STRATEGY: Record<Bucket, Array<{ channel: 'SMS' | 'EMAIL' | 'LETTER'; template: string }>> = {
  '1-30': [{ channel: 'SMS', template: 'GENTLE_REMINDER' }],
  '31-60': [{ channel: 'SMS', template: 'PAST_DUE_NOTICE' }, { channel: 'EMAIL', template: 'PAST_DUE_NOTICE' }],
  '61-90': [{ channel: 'SMS', template: 'FINAL_NOTICE' }, { channel: 'EMAIL', template: 'FINAL_NOTICE' }],
  '90+': [{ channel: 'LETTER', template: 'DEMAND_LETTER' }],
};
