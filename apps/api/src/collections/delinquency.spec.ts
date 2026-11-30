import type { ServicingLine, ServicingSnapshot } from '@whitebank/contracts';
import { assess, bucketFor, daysBetween, principalOwed } from './delinquency';
import { manila, withinContactHours } from './clock';
import { assertRestructureReconciles } from './collections.service';

const line = (seq: number, dueDate: string, status: ServicingLine['status'], paid = '0'): ServicingLine =>
  ({ generation: 1, seq, dueDate, principalCentavos: '10000', interestCentavos: '2000', totalCentavos: '12000', paidCentavos: paid, status });

describe('delinquency buckets (PRD CLX-001)', () => {
  it.each([[0, null], [1, '1-30'], [30, '1-30'], [31, '31-60'], [60, '31-60'], [61, '61-90'], [90, '61-90'], [91, '90+'], [400, '90+']])(
    '%i DPD → %s', (dpd, bucket) => expect(bucketFor(dpd)).toBe(bucket));
  it('rejects negative or fractional DPD', () => {
    expect(() => bucketFor(-1)).toThrow(RangeError);
    expect(() => bucketFor(1.5)).toThrow(RangeError);
  });
  it('counts calendar days across month ends', () => {
    expect(daysBetween('2026-10-27', '2026-11-30')).toBe(34);
    expect(daysBetween('2026-02-28', '2026-03-01')).toBe(1);
  });
});

describe('assess', () => {
  const snap = (lines: ServicingLine[]): ServicingSnapshot => ({ accountNumber: 'X', asOf: '2026-11-30', generation: 1, lines });
  it('runs DPD from the oldest missed instalment and sums arrears and outstanding principal', () => {
    const d = assess(snap([line(1, '2026-09-27', 'PAID', '12000'), line(2, '2026-10-27', 'MISSED', '500'), line(3, '2026-11-27', 'MISSED'), line(4, '2026-12-27', 'UPCOMING')]));
    expect(d).toMatchObject({ dpd: 34, bucket: '31-60' });
    expect(d.overdueCentavos).toBe(11500n + 12000n);
    expect(d.arrearsInterestCentavos).toBe(1500n + 2000n);
    expect(d.outstandingPrincipalCentavos).toBe(30000n); // interest is paid first, so the 500 did not reduce principal
  });
  it('is current when nothing is missed, and ignores closed lines', () => {
    expect(assess(snap([line(1, '2026-10-27', 'CLOSED'), line(2, '2026-12-27', 'UPCOMING')]))).toMatchObject({ dpd: 0, bucket: null, outstandingPrincipalCentavos: 10000n });
  });
  it('applies payments beyond interest to principal', () => {
    expect(principalOwed(line(1, '2026-10-27', 'MISSED', '5000'))).toBe(7000n);
  });
});

describe('contact clock (Asia/Manila, UTC+8)', () => {
  it.each([['2026-11-30T00:00:00Z', true], ['2026-11-29T23:59:00Z', false], ['2026-11-30T11:59:00Z', true], ['2026-11-30T12:00:00Z', false]])(
    '%s within hours: %s', (iso, ok) => expect(withinContactHours(new Date(iso))).toBe(ok));
  it('uses the Manila calendar day', () => expect(manila(new Date('2026-11-30T17:00:00Z')).day).toBe('2026-12-01'));
});

describe('restructure reconciliation', () => {
  const closed = [{ ...line(5, '2026-10-27', 'CLOSED', '2500') }, { ...line(6, '2026-11-27', 'CLOSED') }];
  const ok = { accountNumber: 'X', generation: 2, closedLines: closed, newSchedule: [
    { seq: 1, dueDate: '2026-12-30', principalCentavos: '9500', interestCentavos: '100', totalCentavos: '9600' },
    { seq: 2, dueDate: '2027-01-30', principalCentavos: '10000', interestCentavos: '50', totalCentavos: '10050' },
  ] };
  it('accepts a schedule that sums exactly to the outstanding principal', () => expect(() => assertRestructureReconciles(ok, 19500n, 2)).not.toThrow());
  it('refuses a one-centavo difference', () => {
    const bad = { ...ok, newSchedule: [{ ...ok.newSchedule[0], principalCentavos: '9501', totalCentavos: '9601' }, ok.newSchedule[1]] };
    expect(() => assertRestructureReconciles(bad, 19500n, 2)).toThrow();
  });
});
