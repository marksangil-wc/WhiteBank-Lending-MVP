import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, Not } from 'typeorm';
import type { ApplicationStatus } from '@whitebank/contracts';
import { ApplicationsService, productLimitErrors } from '../applications/applications.service';
import { isDemoMode } from '../config';
import { isUniqueViolation } from '../db/errors';
import { ActivityEvent, Applicant, Application, Disbursement, LoanAccount, LoanProduct, Offer } from '../entities';
import { CustomerAccount } from '../entities/modules/customer';
import { CUSTOMER_TOKEN_TYPE, CustomerPrincipal } from './customer.guard';
import { CustomerApplicationDto, RegisterDto, SignInDto } from './dto';
import { hashPassword, verifyPassword } from './password';
import { STAGE_DESCRIPTION, STAGE_LABEL, stageOf, stepsFor, timelineFor } from './progress';

/** Statuses after which a request is finished, so the borrower may request the same product again. */
const CLOSED: ApplicationStatus[] = ['WITHDRAWN', 'DECLINED', 'AUTO_DECLINED', 'DISBURSED'];
/** Synthetic bureau profile for customers who sign up outside a demo. */
const DEFAULT_PROFILE = 'prime';
const BAD_LOGIN = 'Email or password is incorrect';

/**
 * Customer mobile app (add-on channel, not in the PRD). Borrowers sign up, request a loan and follow it.
 * A request lands as a consented DRAFT (channel MOBILE) in the loan officers' queue; staff submit it for
 * the automated decision and process it in the web app exactly like any other case.
 */
@Injectable()
export class CustomerService {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly jwt: JwtService, private readonly applications: ApplicationsService) {}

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
