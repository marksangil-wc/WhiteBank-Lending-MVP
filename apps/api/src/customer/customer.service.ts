import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, Not } from 'typeorm';
import { IDENTITY_VERIFICATION_PORT, IdentityVerificationPort, ProviderUnavailableError, type ApplicationStatus } from '@whitebank/contracts';
import { ApplicationsService, productLimitErrors } from '../applications/applications.service';
import { AuthUser } from '../auth/auth.guard';
import { payoutAccountFor } from '../booking/booking.service';
import { isDemoMode } from '../config';
import { isUniqueViolation } from '../db/errors';
import { ActivityEvent, Applicant, Application, Disbursement, LoanAccount, LoanProduct, Offer } from '../entities';
import { CustomerAccount, IdentityCheck } from '../entities/modules/customer';
import { TencentEkycError } from './ekyc/tencent-ekyc.adapter';
import { CUSTOMER_TOKEN_TYPE, CustomerPrincipal } from './customer.guard';
import { CustomerApplicationDto, RegisterDto, SignInDto } from './dto';
import { hashPassword, verifyPassword } from '../auth/password';
import { STAGE_DESCRIPTION, STAGE_LABEL, stageOf, stepsFor, timelineFor } from './progress';

/** Statuses after which a request is finished, so the borrower may request the same product again. */
const CLOSED: ApplicationStatus[] = ['WITHDRAWN', 'DECLINED', 'AUTO_DECLINED', 'DISBURSED'];
/** Synthetic bureau profile for customers who sign up outside a demo. */
const DEFAULT_PROFILE = 'prime';
const BAD_LOGIN = 'Email or password is incorrect';
/** A passed identity check is good for new loan requests for this long. */
const IDENTITY_VALID_DAYS = 90;

/**
 * Customer mobile app (add-on channel, not in the PRD). Borrowers sign up, request a loan and follow it.
 * A request lands as a consented DRAFT (channel MOBILE) in the loan officers' queue; staff submit it for
 * the automated decision and process it in the web app exactly like any other case.
 */
@Injectable()
export class CustomerService {
  private readonly log = new Logger('CustomerService');
  constructor(
    @InjectDataSource() private readonly ds: DataSource, private readonly jwt: JwtService, private readonly applications: ApplicationsService,
    @Inject(IDENTITY_VERIFICATION_PORT) private readonly ekyc: IdentityVerificationPort,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    if (new Date(`${dto.dateOfBirth}T00:00:00Z`) >= new Date()) throw new BadRequestException('Date of birth must be in the past');
    const passwordHash = await hashPassword(dto.password);
    const account = await this.ds.transaction(async (m) => {
      if (await m.findOne(CustomerAccount, { where: { email } })) throw new ConflictException('An account with this email already exists');
      const applicant = await m.save(Applicant, m.create(Applicant, {
        fullName: dto.fullName.trim(), dateOfBirth: dto.dateOfBirth, monthlyIncomeCentavos: dto.monthlyIncomeCentavos,
        employer: dto.employer.trim(), employmentMonths: dto.employmentMonths,
        simProfile: isDemoMode() && dto.demoProfile ? dto.demoProfile : DEFAULT_PROFILE,
      }));
      return m.save(CustomerAccount, m.create(CustomerAccount, { email, passwordHash, applicant, applicantId: applicant.id }));
    }).catch((e: unknown) => {
      // Two sign-ups racing on one email: the unique index decides, the loser gets the same answer.
      if (isUniqueViolation(e)) throw new ConflictException('An account with this email already exists');
      throw e;
    });
    return this.session(account);
  }

  async signIn(dto: SignInDto) {
    const account = await this.ds.getRepository(CustomerAccount).findOne({ where: { email: dto.email.trim().toLowerCase() } });
    // Hash even for an unknown email, so the response time doesn't reveal which emails have accounts.
    const ok = await verifyPassword(dto.password, account?.passwordHash ?? 'scrypt$00$00');
    if (!account || !ok) throw new UnauthorizedException(BAD_LOGIN);
    return this.session(account);
  }

  private session(a: CustomerAccount) {
    return { token: this.jwt.sign({ cid: a.id, typ: CUSTOMER_TOKEN_TYPE }), customer: { id: a.id, email: a.email, fullName: a.applicant.fullName } };
  }

  async me(c: CustomerPrincipal) {
    const a = await this.ds.getRepository(CustomerAccount).findOneOrFail({ where: { id: c.accountId } });
    const p = a.applicant;
    return { id: a.id, email: a.email, fullName: p.fullName, dateOfBirth: p.dateOfBirth, employer: p.employer, monthlyIncomeCentavos: p.monthlyIncomeCentavos, employmentMonths: p.employmentMonths };
  }

  /** Products a borrower can request in the app: unsecured only (a home loan needs an appraisal arranged by staff). */
  products() {
    return this.ds.getRepository(LoanProduct).find({
      where: { secured: false },
      select: { id: true, code: true, name: true, minAmountCentavos: true, maxAmountCentavos: true, minTenorMonths: true, maxTenorMonths: true, annualRateBps: true },
      order: { name: 'ASC' },
    });
  }

  async apply(c: CustomerPrincipal, dto: CustomerApplicationDto) {
    const id = await this.ds.transaction(async (m) => {
      const product = await m.findOne(LoanProduct, { where: { id: dto.productId } });
      if (!product || product.secured) throw new BadRequestException('This loan product cannot be requested in the app');
      const errors = productLimitErrors(product, BigInt(dto.amountCentavos), dto.tenorMonths);
      if (errors.length) throw new BadRequestException(errors);
      const since = new Date(Date.now() - IDENTITY_VALID_DAYS * 86_400_000);
      const verified = await m.createQueryBuilder(IdentityCheck, 'c')
        .where('c."customerAccountId" = :id', { id: c.accountId }).andWhere(`c.status = 'PASSED'`).andWhere('c."completedAt" >= :since', { since })
        .getExists();
      if (!verified) throw new ConflictException('Verify your identity before requesting a loan');
      // Lock the borrower so two taps can't both create a request.
      const applicant = await m.findOneOrFail(Applicant, { where: { id: c.applicantId }, lock: { mode: 'pessimistic_write' } });
      const open = await m.findOne(Application, {
        where: { applicant: { id: applicant.id }, product: { id: product.id }, status: Not(In(CLOSED)) }, loadEagerRelations: false,
      });
      if (open) throw new ConflictException(`You already have an open request for this loan (${open.reference})`);
      const app = await this.applications.insertDraft(m, {
        applicant, product, amountCentavos: dto.amountCentavos, tenorMonths: dto.tenorMonths, purpose: dto.purpose.trim(),
      }, { customerId: c.accountId, name: c.name }, { channel: 'MOBILE', consent: true });
      return app.id;
    });
    return this.detail(c, id);
  }

  async list(c: CustomerPrincipal) {
    const apps = await this.ds.getRepository(Application).find({ where: { applicant: { id: c.applicantId } }, order: { createdAt: 'DESC' } });
    return apps.map(summary);
  }

  /** One request, only if it belongs to this borrower (404 otherwise, so other people's ids reveal nothing). */
  async detail(c: CustomerPrincipal, id: string) {
    const app = await this.ds.getRepository(Application).findOne({ where: { id, applicant: { id: c.applicantId } } });
    if (!app) throw new NotFoundException('Request not found');
    const [events, offer, account] = await Promise.all([
      this.ds.getRepository(ActivityEvent).find({ where: { applicationId: id }, order: { createdAt: 'ASC' } }),
      this.ds.getRepository(Offer).findOne({ where: { applicationId: id } }),
      this.ds.getRepository(LoanAccount).findOne({ where: { applicationId: id }, loadEagerRelations: false }),
    ]);
    const disbursement = account ? await this.ds.getRepository(Disbursement).findOne({ where: { loanAccountId: account.id }, loadEagerRelations: false }) : null;
    const withdrawnFrom = app.status === 'WITHDRAWN' ? (events.filter((e) => e.toStatus === 'WITHDRAWN').at(-1)?.fromStatus as ApplicationStatus | undefined) : null;
    const stage = stageOf(app.status);
    return {
      ...summary(app),
      stageDescription: STAGE_DESCRIPTION[stage],
      steps: stepsFor(app.status, withdrawnFrom),
      timeline: timelineFor(events),
      offer: offer ? {
        principalCentavos: offer.principalCentavos, tenorMonths: offer.tenorMonths, annualRateBps: offer.annualRateBps, effectiveAnnualRateBps: offer.effectiveAnnualRateBps,
        instalmentCentavos: offer.instalmentCentavos, totalRepayableCentavos: offer.totalRepayableCentavos, signedAt: offer.signedAt,
      } : null,
      loanAccount: account ? { accountNumber: account.accountNumber, bookedAt: account.createdAt } : null,
      disbursement: disbursement ? {
        amountCentavos: disbursement.amountCentavos, reference: disbursement.reference, destination: mask(disbursement.destination), disbursedAt: disbursement.createdAt,
      } : null,
    };
  }

  /**
   * The borrower's WhiteBank savings account (SIMULATED): the account their loans pay out to. Its balance is what
   * has been credited to it, i.e. the loan disbursements, so the app reflects a payout as soon as staff disburse.
   */
  async wallet(c: CustomerPrincipal) {
    const accountNumber = payoutAccountFor(c.applicantId);
    // Parameterised SQL: the destination and applicant both come from the signed-in borrower, never from input.
    const rows: Array<{ id: string; amountCentavos: string; reference: string; createdAt: Date; loanReference: string }> = await this.ds.query(
      `SELECT d.id, d."amountCentavos"::text AS "amountCentavos", d.reference, d."createdAt", a.reference AS "loanReference"
         FROM disbursements d
         JOIN loan_accounts la ON la.id::text = d."loanAccountId"::text
         JOIN applications a ON a.id::text = la."applicationId"::text
        WHERE d.destination = $1 AND a."applicantId" = $2
        ORDER BY d."createdAt" DESC`,
      [accountNumber, c.applicantId],
    );
    const balance = rows.reduce((sum, r) => sum + BigInt(r.amountCentavos), 0n);
    return {
      accountName: 'WhiteBank Savings', accountNumber, availableBalanceCentavos: balance.toString(), simulated: true,
      transactions: rows.map((r) => ({
        id: r.id, type: 'LOAN_DISBURSEMENT' as const, description: `Loan disbursement · ${r.loanReference}`,
        amountCentavos: r.amountCentavos, reference: r.reference, at: new Date(r.createdAt).toISOString(),
      })),
    };
  }

  /** Starts an eKYC session; the app opens `verificationUrl` in a browser. */
  async startIdentityCheck(c: CustomerPrincipal, completeUrl: string) {
    let session;
    try {
      session = await this.ekyc.start({ applicantId: c.applicantId, redirectUrl: completeUrl, extra: c.accountId });
    } catch (e) { throw providerProblem(e); }
    const check = await this.ds.getRepository(IdentityCheck).save(this.ds.getRepository(IdentityCheck).create({
      customerAccountId: c.accountId, applicantId: c.applicantId, provider: session.source, bizToken: session.bizToken,
      status: 'PENDING', errorCode: null, errorMessage: null, similarity: null, documentPassed: null, attempts: 0, completedAt: null,
    }));
    return { ...identityView(check), verificationUrl: session.verificationUrl };
  }

  /** The borrower's own check; a pending one is refreshed from the provider first. */
  async identityCheck(c: CustomerPrincipal, id: string) {
    const check = await this.ds.getRepository(IdentityCheck).findOne({ where: { id, customerAccountId: c.accountId } });
    if (!check) throw new NotFoundException('Identity check not found');
    return identityView(await this.refresh(check));
  }

  /** The borrower's most recent check, or null. */
  async latestIdentityCheck(c: CustomerPrincipal) {
    const check = await this.ds.getRepository(IdentityCheck).findOne({ where: { customerAccountId: c.accountId }, order: { createdAt: 'DESC' } });
    return check ? identityView(await this.refresh(check)) : null;
  }

  /** Where the provider sends the browser back to. Looks the session up by its token and records the outcome. */
  async completeIdentityCheck(token: string) {
    const check = await this.ds.getRepository(IdentityCheck).findOne({ where: { bizToken: token } });
    if (!check) return null;
    return identityView(await this.refresh(check));
  }

  /** Staff view for a case they can see: the applicant's identity checks, newest first (outcomes only). */
  async identityChecksForCase(applicationId: string, user: AuthUser) {
    const app = await this.applications.getVisible(applicationId, user);
    const checks = await this.ds.getRepository(IdentityCheck).find({ where: { applicantId: app.applicant.id }, order: { createdAt: 'DESC' }, take: 5 });
    return checks.map(identityView);
  }

  private async refresh(check: IdentityCheck): Promise<IdentityCheck> {
    if (check.status !== 'PENDING') return check;
    let r;
    try { r = await this.ekyc.result(check.bizToken); } catch (e) {
      // Still pending: the provider is down or the session expired; the borrower can start again.
      this.log.warn(`identity check ${check.id}: ${(e as Error).message.split('—')[0]}`);
      return check;
    }
    if (r.pending) return check;
    Object.assign(check, {
      status: r.passed ? 'PASSED' : 'FAILED', errorCode: r.errorCode, errorMessage: r.errorMessage, similarity: r.similarity,
      documentPassed: r.documentPassed, attempts: r.attempts, completedAt: new Date(),
    });
    // Only one writer wins if the app and the redirect refresh at the same moment.
    await this.ds.getRepository(IdentityCheck).update({ id: check.id, status: 'PENDING' }, {
      status: check.status, errorCode: check.errorCode, errorMessage: check.errorMessage, similarity: check.similarity,
      documentPassed: check.documentPassed, attempts: check.attempts, completedAt: check.completedAt,
    });
    return check;
  }
}

function summary(a: Application) {
  const stage = stageOf(a.status);
  return {
    id: a.id, reference: a.reference, productName: a.product.name, amountCentavos: a.amountCentavos, tenorMonths: a.tenorMonths, purpose: a.purpose,
    status: a.status, stage, stageLabel: STAGE_LABEL[stage], createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
}

/** Shows only the last four characters of a payout account. */
export function mask(destination: string) {
  return destination.length <= 4 ? destination : `•••• ${destination.slice(-4)}`;
}

function identityView(c: IdentityCheck) {
  return {
    id: c.id, provider: c.provider, status: c.status, message: c.errorMessage, similarity: c.similarity,
    documentPassed: c.documentPassed, attempts: c.attempts, createdAt: c.createdAt, completedAt: c.completedAt,
  };
}

const EKYC_UNAVAILABLE = 'Identity verification is unavailable right now. Please try again in a few minutes.';

/**
 * Provider down or rejecting the request: tell the borrower to try again. In demo mode the provider's error code and
 * a short part of its message are appended so a sandbox integration can be diagnosed; outside demo mode, neither.
 */
export function providerProblem(e: unknown, demo = isDemoMode()) {
  if (e instanceof TencentEkycError) {
    return new ServiceUnavailableException(demo ? `${EKYC_UNAVAILABLE} (Tencent: ${e.code}: ${e.detail.slice(0, 200)})` : EKYC_UNAVAILABLE);
  }
  if (e instanceof ProviderUnavailableError) return new ServiceUnavailableException(demo ? `${EKYC_UNAVAILABLE} (${e.provider} ${e.mode})` : EKYC_UNAVAILABLE);
  return e;
}
