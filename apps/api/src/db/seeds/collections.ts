import type { EntityManager } from 'typeorm';
import { Applicant, Application, BookingRequest, DecisionRecord, Disbursement, LoanAccount, LoanProduct, Offer, ScheduleLine, SimCoreLoan, User } from '../../entities';
import { decide, RULESET_V1, type DecisionInputs } from '../../decision/decision-engine';
import { disclose, disclosureHash } from '../../offers/terms';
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

  const [product, officer, ops, ops2] = await Promise.all([
    m.findOneOrFail(LoanProduct, { where: { code: 'PL-STD' } }),
    m.findOneOrFail(User, { where: { email: 'officer@whitebank.test' } }),
    m.findOneOrFail(User, { where: { email: 'ops@whitebank.test' } }),
    m.findOneOrFail(User, { where: { email: 'ops2@whitebank.test' } }),
  ]);
  const existing = await m.findOne(Application, { where: { reference: TERESA.reference } });
  if (existing) return seedTeresaHistory(m, existing, teresa, product, officer, ops, ops2);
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
    annualRateBps: TERESA.annualRateBps, tenorMonths: TERESA.tenorMonths, bookedBy: ops2,
  }));
  await m.save(ScheduleLine, schedule.map((l) => m.create(ScheduleLine, { loanAccount: account, ...l })));
  await m.save(SimCoreLoan, m.create(SimCoreLoan, {
    idempotencyKey: 'seed-f7-teresa-core', applicationId: app.id, accountNumber: TERESA.accountNumber,
    result: { accountNumber: TERESA.accountNumber, schedule, source: 'SIMULATED_CORE' },
  }));
  await m.save(SimServicingLine, schedule.map((l) => m.create(SimServicingLine, {
    accountNumber: TERESA.accountNumber, generation: 1, ...l, paidCentavos: '0', missed: TERESA.missedSeqs.includes(l.seq), closed: false,
  })));
  await seedTeresaHistory(m, app, teresa, product, officer, ops, ops2);
}

/**
 * The records a real loan picks up on its way to DISBURSED: decision, signed offer, booking request and payout.
 * Without them the case page shows no offer and reconciliation fails. Each is written only if missing, so an
 * older database that already holds Teresa's loan gets the history added on the next seed run.
 */
async function seedTeresaHistory(m: EntityManager, app: Application, teresa: Applicant, product: LoanProduct, officer: User, ops: User, ops2: User): Promise<void> {
  const id = app.id;
  const principal = TERESA.principalCentavos.toString();
  if (!(await m.findOne(DecisionRecord, { where: { application: { id } } }))) {
    const fx = PRIME_BUREAU;
    const inputs: DecisionInputs = {
      asOfDate: '2026-05-20', dateOfBirth: teresa.dateOfBirth, monthlyIncomeCentavos: teresa.monthlyIncomeCentavos, employmentMonths: teresa.employmentMonths,
      amountCentavos: principal, tenorMonths: TERESA.tenorMonths, annualRateBps: TERESA.annualRateBps, autoApproveLimitCentavos: product.autoApproveLimitCentavos,
      bureau: fx, aml: { sanctionsHit: false, watchlist: [] }, automationPaused: false, ruleset: RULESET_V1,
    };
    const result = decide(inputs);
    await m.save(DecisionRecord, m.create(DecisionRecord, { application: { id } as Application, inputs: inputs as unknown as Record<string, unknown>, ...result, shadow: null }));
  }
  if (!(await m.findOne(Offer, { where: { applicationId: id } }))) {
    const d = disclose(principal, TERESA.tenorMonths, TERESA.annualRateBps);
    await m.save(Offer, m.create(Offer, { applicationId: id, ...d, documentHash: disclosureHash(id, d), envelopeId: 'SIM-ENV-F7TERESA', signedAt: new Date('2026-05-21T02:00:00Z'), sentBy: officer }));
  }
  if (!(await m.findOne(BookingRequest, { where: { applicationId: id } }))) {
    await m.save(BookingRequest, m.create(BookingRequest, {
      applicationId: id, principalCentavos: principal, tenorMonths: TERESA.tenorMonths, annualRateBps: TERESA.annualRateBps,
      firstDueDate: TERESA.firstDueDate, destinationAccount: 'SIM-ACCT-F7TERESA', preparedBy: ops,
    }));
  }
  const account = await m.findOneOrFail(LoanAccount, { where: { applicationId: id } });
  if (!(await m.findOne(Disbursement, { where: { loanAccountId: account.id } }))) {
    await m.save(Disbursement, m.create(Disbursement, {
      loanAccountId: account.id, idempotencyKey: 'seed-f7-teresa-disbursement', amountCentavos: principal,
      destination: 'SIM-ACCT-F7TERESA', reference: 'SIM-PAY-F7TERESA', requestedBy: ops2,
    }));
  }
}

/** The simulated bureau's prime profile (simulators/fixtures.ts), as decision inputs. */
const PRIME_BUREAU = { bureauScore: 702, tradelines: 8, existingDefault: false, monthlyDebtCentavos: String(8_000_00) };
