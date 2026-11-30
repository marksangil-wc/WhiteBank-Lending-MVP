import {
  BadGatewayException, BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import {
  CORE_BANKING_PORT, CoreBankingPort, CoreBookingResult, DISBURSEMENT_PORT, DisbursementPort, ProviderUnavailableError,
} from '@whitebank/contracts';
import { Application, Approval, BookingRequest, DecisionRecord, Disbursement, LoanAccount, Offer, ScheduleLine, User } from '../entities';
import { AuthUser } from '../auth/auth.guard';
import { isUniqueViolation } from '../db/errors';
import { ApplicationsService } from '../applications/applications.service';
import { firstDueDateFor } from '../money/dates';
import { WorkflowService } from '../workflow/workflow.service';
import { approvedTerms, decidedRateBps } from '../offers/terms';
import { securedChecklistItems, securedPayoutAccount, securedReconcileChecks } from '../home-loan/secured';

const KEY_RE = /^[A-Za-z0-9-]{8,100}$/;

/**
 * The borrower's own WhiteBank savings account (SIMULATED) that an unsecured loan pays out to. The customer app
 * shows this same account as the borrower's wallet, so a disbursement appears in its balance.
 */
export function payoutAccountFor(applicantId: string): string {
  return `SIM-CASA-${applicantId.slice(0, 8).toUpperCase()}`;
}

@Injectable()
export class BookingService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly workflow: WorkflowService,
    private readonly apps: ApplicationsService,
    @Inject(CORE_BANKING_PORT) private readonly core: CoreBankingPort,
    @Inject(DISBURSEMENT_PORT) private readonly payments: DisbursementPort,
  ) {}

  /** Maker step: fixes the terms to book (the approved terms) and who prepared them. */
  async prepare(id: string, user: AuthUser, today = new Date()) {
    await this.apps.getVisible(id, user);
    return this.ds.transaction(async (m) => {
      const app = await this.lock(m, id);
      if (app.status !== 'OFFER_ACCEPTED') throw new ConflictException(`Case is ${app.status}; the borrower must accept the offer before booking`);
      const list = await this.buildChecklist(m, app);
      if (!list.allOk) {
        throw new ConflictException({ statusCode: 409, error: 'CHECKLIST_FAILED', message: `Pre-booking checklist failed: ${list.items.filter((i) => !i.ok).map((i) => i.item).join('; ')}` });
      }
      const offer = await m.findOneOrFail(Offer, { where: { applicationId: id } });
      const req = await m.save(BookingRequest, m.create(BookingRequest, {
        applicationId: id, principalCentavos: offer.principalCentavos, tenorMonths: offer.tenorMonths, annualRateBps: offer.annualRateBps,
        firstDueDate: firstDueDateFor(today),
        destinationAccount: (await securedPayoutAccount(m, app)) ?? payoutAccountFor(app.applicant.id),
        preparedBy: { id: user.id } as User,
      }));
      await this.workflow.transition(m, app, 'BOOKING_PENDING', user, 'BOOKING_PREPARED', {
        bookingRequestId: req.id, principalCentavos: req.principalCentavos, tenorMonths: req.tenorMonths, firstDueDate: req.firstDueDate,
      });
      return { application: app, bookingRequest: req };
    });
  }

  /**
   * Checker step: books in the core. Safe to repeat with the same Idempotency-Key:
   * the core is idempotent by key, and loan_accounts has unique constraints on the application and the key,
   * so a retry can never create a second loan account.
   */
  async confirm(id: string, key: string | undefined, user: AuthUser) {
    assertKey(key);
    const app = await this.apps.getVisible(id, user);
    const keyOwner = await this.ds.getRepository(LoanAccount).findOne({ where: { bookingIdempotencyKey: key } });
    if (keyOwner && keyOwner.applicationId !== id) throw keyReused();
    const replay = await this.replayBooking(id, key);
    if (replay) return replay;

    if (app.status !== 'BOOKING_PENDING') throw new ConflictException(`Case is ${app.status}; prepare the booking first`);
    const req = await this.ds.getRepository(BookingRequest).findOneByOrFail({ applicationId: id });
    if (req.preparedBy.id === user.id) throw new ForbiddenException('Maker-checker: you prepared this booking, so another operations user must confirm it');

    let booked: CoreBookingResult;
    try {
      // The core gets a server-side key fixed per booking request, so every retry (any user, any client key)
      // reaches the same core loan, even after a lost response.
      booked = await this.core.bookLoan({
        idempotencyKey: coreKey(req), applicationId: id, customerRef: app.applicant.id,
        principalCentavos: req.principalCentavos, annualRateBps: req.annualRateBps, tenorMonths: req.tenorMonths, firstDueDate: req.firstDueDate,
      });
    } catch (e) {
      if (!(e instanceof ProviderUnavailableError)) throw e;
      await this.ds.transaction((m) => this.workflow.log(m, id, user, 'BOOKING_FAILED', 'BOOKING_PENDING', 'BOOKING_PENDING', { provider: 'core', mode: e.mode, idempotencyKey: key }));
      throw new ServiceUnavailableException({
        statusCode: 503, error: 'CORE_UNAVAILABLE',
        message: e.mode === 'timeout'
          ? 'Core banking did not confirm in time. The loan may or may not exist in the core. Retry with the same Idempotency-Key; it will not create a second loan.'
          : 'Core banking is unavailable. Nothing was booked. Retry with the same Idempotency-Key.',
      });
    }
    assertScheduleReconciles(booked, BigInt(req.principalCentavos), req.tenorMonths);

    try {
      return await this.ds.transaction(async (m) => {
        const locked = await this.lock(m, id);
        if (locked.status !== 'BOOKING_PENDING') throw new ConflictException(`Case is ${locked.status}`);
        const totalInterest = booked.schedule.reduce((a, l) => a + BigInt(l.interestCentavos), 0n);
        const account = await m.save(LoanAccount, m.create(LoanAccount, {
          applicationId: id, accountNumber: booked.accountNumber, bookingIdempotencyKey: key,
          principalCentavos: req.principalCentavos, totalInterestCentavos: totalInterest.toString(),
          annualRateBps: req.annualRateBps, tenorMonths: req.tenorMonths, bookedBy: { id: user.id } as User,
        }));
        await m.save(ScheduleLine, booked.schedule.map((l) => m.create(ScheduleLine, { loanAccount: account, ...l })));
        await this.workflow.transition(m, locked, 'BOOKED', user, 'LOAN_BOOKED', {
          accountNumber: account.accountNumber, principalCentavos: account.principalCentavos, totalInterestCentavos: account.totalInterestCentavos,
          idempotencyKey: key, source: booked.source,
        });
        return { replayed: false, application: locked, loanAccount: account, schedule: booked.schedule };
      });
    } catch (e) {
      // A concurrent confirm won the race: return its result if it used our key, otherwise refuse.
      if (isUniqueViolation(e) || e instanceof ConflictException) {
        const again = await this.replayBooking(id, key);
        if (again) return again;
      }
      if (isUniqueViolation(e)) throw keyReused();
      throw e;
    }
  }

  async disburse(id: string, key: string | undefined, user: AuthUser) {
    assertKey(key);
    const app = await this.apps.getVisible(id, user);
    const existing = await this.ds.getRepository(Disbursement).findOne({ where: { idempotencyKey: key } });
    const mine = await this.ds.getRepository(LoanAccount).findOne({ where: { applicationId: id } });
    if (existing && existing.loanAccountId !== mine?.id) throw keyReused();
    const replay = await this.replayDisbursement(id, key);
    if (replay) return replay;

    if (app.status !== 'BOOKED') throw new ConflictException(`Case is ${app.status}; only booked loans can be disbursed`);
    const account = await this.ds.getRepository(LoanAccount).findOneByOrFail({ applicationId: id });
    const req = await this.ds.getRepository(BookingRequest).findOneByOrFail({ applicationId: id });

    let sent;
    try {
      sent = await this.payments.disburse({ idempotencyKey: `pay-${account.id}`, accountNumber: account.accountNumber, amountCentavos: account.principalCentavos, destination: req.destinationAccount });
    } catch (e) {
      if (!(e instanceof ProviderUnavailableError)) throw e;
      await this.ds.transaction((m) => this.workflow.log(m, id, user, 'DISBURSEMENT_FAILED', 'BOOKED', 'BOOKED', { provider: 'disbursement', mode: e.mode, idempotencyKey: key }));
      throw new ServiceUnavailableException({ statusCode: 503, error: 'DISBURSEMENT_UNAVAILABLE', message: 'The payment service did not confirm. Retry with the same Idempotency-Key; it will not pay out twice.' });
    }

    try {
      return await this.ds.transaction(async (m) => {
        const locked = await this.lock(m, id);
        if (locked.status !== 'BOOKED') throw new ConflictException(`Case is ${locked.status}`);
        const d = await m.save(Disbursement, m.create(Disbursement, {
          loanAccountId: account.id, idempotencyKey: key, amountCentavos: account.principalCentavos,
          destination: req.destinationAccount, reference: sent.reference, requestedBy: { id: user.id } as User,
        }));
        await this.workflow.transition(m, locked, 'DISBURSED', user, 'FUNDS_DISBURSED', { reference: d.reference, amountCentavos: d.amountCentavos, destination: d.destination, idempotencyKey: key });
        return { replayed: false, application: locked, disbursement: d };
      });
    } catch (e) {
      if (isUniqueViolation(e) || e instanceof ConflictException) {
        const again = await this.replayDisbursement(id, key);
        if (again) return again;
      }
      if (isUniqueViolation(e)) throw keyReused();
      throw e;
    }
  }

  /** Pre-booking checklist (PRD BKG-001): shown to operations and enforced by prepare. */
  async checklist(id: string, user: AuthUser) {
    const app = await this.apps.getVisible(id, user);
    return this.buildChecklist(this.ds.manager, app);
  }

  private async buildChecklist(m: EntityManager, app: Application) {
    const id = app.id;
    const decision = await m.findOne(DecisionRecord, { where: { application: { id } }, order: { createdAt: 'DESC' } });
    const approval = await m.findOne(Approval, { where: { application: { id }, decision: 'APPROVED' }, order: { createdAt: 'DESC' } });
    const offer = await m.findOne(Offer, { where: { applicationId: id } });
    const terms = await approvedTerms(m, app);
    const rate = decision ? await decidedRateBps(m, id) : null;
    const items = [
      { item: 'Consent recorded', ok: !!app.consentGivenAt, detail: app.consentVersion ?? 'missing' },
      { item: 'Decision record stored', ok: !!decision, detail: decision ? `${decision.outcome} (${decision.rulesetVersion})` : 'missing' },
      { item: 'Approved (automatically or by an approver)', ok: decision?.outcome === 'AUTO_APPROVE' || !!approval, detail: approval ? 'approver' : decision?.outcome ?? '—' },
      { item: 'Offer signed by the borrower', ok: !!offer, detail: offer ? offer.envelopeId : 'not signed' },
      {
        item: 'Signed terms match the approval and decided rate',
        ok: !!offer && offer.principalCentavos === terms.principalCentavos && offer.tenorMonths === terms.tenorMonths && offer.annualRateBps === rate,
        detail: offer ? `${offer.principalCentavos} / ${offer.tenorMonths} mo / ${offer.annualRateBps} bps` : '—',
      },
      ...(await securedChecklistItems(m, app)),
    ];
    return { allOk: items.every((i) => i.ok), items };
  }

  /** Loan account, schedule and disbursement for a booked case (any role that can see the case). */
  async loanAccount(id: string, user: AuthUser) {
    await this.apps.getVisible(id, user);
    const account = await this.ds.getRepository(LoanAccount).findOne({ where: { applicationId: id } });
    if (!account) throw new NotFoundException('This case has no loan account yet');
    const [schedule, disbursement] = await Promise.all([
      this.ds.getRepository(ScheduleLine).find({ where: { loanAccount: { id: account.id } }, order: { seq: 'ASC' } }),
      this.ds.getRepository(Disbursement).findOne({ where: { loanAccountId: account.id } }),
    ]);
    return { loanAccount: account, schedule, disbursement };
  }

  /** Cross-checks that case status, decision, approval, loan account, schedule and disbursement agree. */
  async reconcile(id: string, user: AuthUser) {
    const app = await this.apps.getVisible(id, user);
    const checks: Array<{ check: string; ok: boolean; detail: string }> = [];
    const decision = await this.ds.getRepository(DecisionRecord).findOne({ where: { application: { id } }, order: { createdAt: 'DESC' } });
    checks.push({ check: 'Decision record exists', ok: !!decision, detail: decision ? `${decision.outcome} (${decision.rulesetVersion})` : 'missing' });
    const account = await this.ds.getRepository(LoanAccount).findOne({ where: { applicationId: id } });
    const booked = ['BOOKED', 'DISBURSED'].includes(app.status);
    checks.push({ check: 'Loan account matches status', ok: booked === !!account, detail: account ? account.accountNumber : 'none' });
    if (account) {
      const terms = await approvedTerms(this.ds.manager, app);
      checks.push({ check: 'Booked principal equals approved amount', ok: terms.principalCentavos === account.principalCentavos, detail: `${account.principalCentavos} vs ${terms.principalCentavos}` });
      checks.push({ check: 'Booked tenor equals approved tenor', ok: terms.tenorMonths === account.tenorMonths, detail: `${account.tenorMonths} vs ${terms.tenorMonths} months` });
      // A case with no decision record fails this check instead of failing the whole report.
      const rate = decision ? await decidedRateBps(this.ds.manager, id).catch(() => null) : null;
      checks.push({ check: 'Booked rate equals the rate the decision used', ok: rate === account.annualRateBps, detail: rate === null ? 'no decided rate' : `${account.annualRateBps} vs ${rate} bps` });
      const offer = await this.ds.getRepository(Offer).findOne({ where: { applicationId: id } });
      checks.push({ check: 'Loan account matches the signed offer', ok: !!offer && offer.principalCentavos === account.principalCentavos && offer.tenorMonths === account.tenorMonths && offer.annualRateBps === account.annualRateBps && offer.totalInterestCentavos === account.totalInterestCentavos, detail: offer ? offer.envelopeId : 'no signed offer' });
      const req = await this.ds.getRepository(BookingRequest).findOne({ where: { applicationId: id } });
      checks.push({ check: 'Loan account matches the prepared booking', ok: !!req && req.principalCentavos === account.principalCentavos && req.tenorMonths === account.tenorMonths && req.annualRateBps === account.annualRateBps, detail: req ? 'principal, tenor, rate' : 'no booking request' });
      const lines = await this.ds.getRepository(ScheduleLine).find({ where: { loanAccount: { id: account.id } } });
      const sp = lines.reduce((a, l) => a + BigInt(l.principalCentavos), 0n);
      const si = lines.reduce((a, l) => a + BigInt(l.interestCentavos), 0n);
      const st = lines.reduce((a, l) => a + BigInt(l.totalCentavos), 0n);
      checks.push({ check: 'Schedule principal sums to loan principal', ok: sp === BigInt(account.principalCentavos), detail: `${sp}` });
      checks.push({ check: 'Schedule total = principal + interest', ok: st === sp + si && si === BigInt(account.totalInterestCentavos), detail: `${st} = ${sp} + ${si}` });
      checks.push({ check: 'Schedule has one line per month', ok: lines.length === account.tenorMonths, detail: `${lines.length}/${account.tenorMonths}` });
      const d = await this.ds.getRepository(Disbursement).find({ where: { loanAccountId: account.id } });
      checks.push({ check: 'Disbursements match status', ok: (app.status === 'DISBURSED') === (d.length === 1) && d.length <= 1, detail: `${d.length} disbursement(s)` });
      if (d[0]) checks.push({ check: 'Disbursed amount equals principal', ok: d[0].amountCentavos === account.principalCentavos, detail: d[0].amountCentavos });
      checks.push(...(await securedReconcileChecks(this.ds.manager, app, d[0])));
    }
    return { status: app.status, allOk: checks.every((c) => c.ok), checks };
  }





  private async replayBooking(id: string, key: string) {
    const account = await this.ds.getRepository(LoanAccount).findOne({ where: { applicationId: id } });
    if (!account) return null;
    if (account.bookingIdempotencyKey !== key) throw new ConflictException({ statusCode: 409, error: 'ALREADY_BOOKED', message: `Already booked as ${account.accountNumber}; a different request cannot book it again` });
    const schedule = await this.ds.getRepository(ScheduleLine).find({ where: { loanAccount: { id: account.id } }, order: { seq: 'ASC' } });
    const application = await this.ds.getRepository(Application).findOneByOrFail({ id });
    return { replayed: true, application, loanAccount: account, schedule };
  }

  private async replayDisbursement(id: string, key: string) {
    const account = await this.ds.getRepository(LoanAccount).findOne({ where: { applicationId: id } });
    if (!account) return null;
    const d = await this.ds.getRepository(Disbursement).findOne({ where: { loanAccountId: account.id } });
    if (!d) return null;
    if (d.idempotencyKey !== key) throw new ConflictException({ statusCode: 409, error: 'ALREADY_DISBURSED', message: `Already paid out (${d.reference}); a different request cannot pay out again` });
    const application = await this.ds.getRepository(Application).findOneByOrFail({ id });
    return { replayed: true, application, disbursement: d };
  }

  private async lock(m: EntityManager, id: string) {
    const locked = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
    if (!locked) throw new ConflictException('Case not found');
    const full = await m.findOneOrFail(Application, { where: { id } });
    Object.assign(locked, { applicant: full.applicant, product: full.product });
    return locked;
  }
}

function coreKey(req: BookingRequest) { return `bk-${req.id}`; }

/** A client key belongs to one case; reusing it elsewhere is refused instead of replaying the wrong result. */
function keyReused() {
  return new ConflictException({ statusCode: 409, error: 'IDEMPOTENCY_KEY_REUSED', message: 'This Idempotency-Key was already used for a different case. Use a new key for this case.' });
}

function assertKey(key: string | undefined): asserts key is string {
  if (!key || !KEY_RE.test(key)) throw new BadRequestException('Idempotency-Key header is required (8–100 letters, digits or dashes)');
}

/** Lending verifies the core's schedule before accepting it. */
export function assertScheduleReconciles(r: CoreBookingResult, principal: bigint, tenor: number) {
  const sp = r.schedule.reduce((a, l) => a + BigInt(l.principalCentavos), 0n);
  const lineOk = r.schedule.every((l) => BigInt(l.totalCentavos) === BigInt(l.principalCentavos) + BigInt(l.interestCentavos));
  if (r.schedule.length !== tenor || sp !== principal || !lineOk) {
    throw new BadGatewayException('Core returned a schedule that does not reconcile to the principal; booking not recorded');
  }
}
