import type { EntityManager } from 'typeorm';
import { Applicant, Application, LoanAccount, LoanProduct, ScheduleLine, SimCoreLoan, User } from '../../entities';
import { SimServicingClock, SimServicingLine } from '../../entities/modules/collections';
import { amortize } from '../../money/amortization';
import { addMonths } from '../../money/dates';

/** PRD F7 demo: Teresa Villanueva's loan, booked mid-2026, with two failed auto-debits. */
export const TERESA = {
  reference: 'WB-F7TERESA', accountNumber: 'SIM-LN-F7000001', principalCentavos: 12_000_000n, tenorMonths: 24, annualRateBps: 2400,
  firstDueDate: '2026-06-27', missedSeqs: [5, 6], asOf: '2026-11-30', // oldest missed due 2026-10-27 → 34 DPD on the as-of date
};

/** Synthetic seed data for the F7 track. Must be safe to re-run. */
export async function seedCollections(m: EntityManager): Promise<void> {
  await m.upsert(User, [
    { email: 'collector@whitebank.test', name: 'Jun Ramos', role: 'COLLECTOR', authorityLimitCentavos: null },
    { email: 'collector2@whitebank.test', name: 'Mia Torres', role: 'COLLECTOR', authorityLimitCentavos: null },
  ], ['email']);

  let teresa = await m.findOne(Applicant, { where: { fullName: 'Teresa Villanueva' } });
  if (!teresa) {
    teresa = await m.save(Applicant, m.create(Applicant, {
      fullName: 'Teresa Villanueva', dateOfBirth: '1987-02-09', monthlyIncomeCentavos: String(55_000_00), employer: 'Sunrise Bakeshop', employmentMonths: 30, simProfile: 'prime',
    }));
  }
  // The business date only gets a default; a demo that moved it keeps its date.
  await m.createQueryBuilder().insert().into(SimServicingClock).values({ id: 1, asOf: TERESA.asOf }).orIgnore().execute();

  if (await m.findOne(Application, { where: { reference: TERESA.reference } })) return;
  const [product, officer, ops] = await Promise.all([
    m.findOneOrFail(LoanProduct, { where: { code: 'PL-STD' } }),
    m.findOneOrFail(User, { where: { email: 'officer@whitebank.test' } }),
    m.findOneOrFail(User, { where: { email: 'ops2@whitebank.test' } }),
  ]);
  const app = await m.save(Application, m.create(Application, {
    reference: TERESA.reference, applicant: teresa, product, amountCentavos: TERESA.principalCentavos.toString(), tenorMonths: TERESA.tenorMonths,
    purpose: 'Bakery equipment', status: 'DISBURSED', consentVersion: 'consent-v1', consentGivenAt: new Date('2026-05-20T02:00:00Z'), createdBy: officer,
  }));
  const s = amortize(TERESA.principalCentavos, TERESA.annualRateBps, TERESA.tenorMonths);
  const schedule = s.lines.map((l) => ({
    seq: l.seq, dueDate: addMonths(TERESA.firstDueDate, l.seq - 1),
    principalCentavos: l.principal.toString(), interestCentavos: l.interest.toString(), totalCentavos: l.total.toString(),
  }));
  const account = await m.save(LoanAccount, m.create(LoanAccount, {
    applicationId: app.id, accountNumber: TERESA.accountNumber, bookingIdempotencyKey: 'seed-f7-teresa-booking',
    principalCentavos: TERESA.principalCentavos.toString(), totalInterestCentavos: s.totalInterest.toString(),
    annualRateBps: TERESA.annualRateBps, tenorMonths: TERESA.tenorMonths, bookedBy: ops,
  }));
  await m.save(ScheduleLine, schedule.map((l) => m.create(ScheduleLine, { loanAccount: account, ...l })));
  await m.save(SimCoreLoan, m.create(SimCoreLoan, {
    idempotencyKey: 'seed-f7-teresa-core', applicationId: app.id, accountNumber: TERESA.accountNumber,
    result: { accountNumber: TERESA.accountNumber, schedule, source: 'SIMULATED_CORE' },
  }));
  await m.save(SimServicingLine, schedule.map((l) => m.create(SimServicingLine, {
    accountNumber: TERESA.accountNumber, generation: 1, ...l, paidCentavos: '0', missed: TERESA.missedSeqs.includes(l.seq), closed: false,
  })));
}
