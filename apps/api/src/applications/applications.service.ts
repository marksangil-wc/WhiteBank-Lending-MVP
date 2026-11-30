import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  BUREAU_PORT, BureauPort, KYC_AML_PORT, KycAmlPort, OCR_PORT, PayslipOcrPort, ProviderUnavailableError,
} from '@whitebank/contracts';
import Decimal from 'decimal.js';
import { ServiceUnavailableException } from '@nestjs/common';
import { RulesetsService } from '../rulesets/rulesets.service';
import { ActivityEvent, Applicant, Application, Approval, ComplianceEscalation, DecisionRecord, DocumentExtraction, InformationRequest, LoanProduct, Recommendation, User } from '../entities';
import { decide, DecisionInputs, RULESET_V1, SCORECARD_VERSION } from '../decision/decision-engine';
import { AuthUser } from '../auth/auth.guard';
import { VISIBLE_STATUSES } from '../workflow/state-machine';
import { WorkflowService } from '../workflow/workflow.service';
import { CreateApplicationDto } from './dto';
import { CONSENT_VERSION } from '../offers/terms';
import { appraisedValueForSubmit } from '../home-loan/secured';

/** A borrower creating their own application in the customer app. */
export interface CustomerCreator { customerId: string; name: string }

const OUTCOME_STATUS = { AUTO_APPROVE: 'AUTO_APPROVED', REFER: 'REFERRED', AUTO_DECLINE: 'AUTO_DECLINED' } as const;

@Injectable()
export class ApplicationsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly workflow: WorkflowService,
    @Inject(BUREAU_PORT) private readonly bureau: BureauPort,
    @Inject(KYC_AML_PORT) private readonly aml: KycAmlPort,
    @Inject(OCR_PORT) private readonly ocr: PayslipOcrPort,
    private readonly rulesets: RulesetsService,
  ) {}

  async create(dto: CreateApplicationDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const product = await m.findOne(LoanProduct, { where: { id: dto.productId } });
      if (!product) throw new BadRequestException('Unknown loan product');
      const applicant = await m.findOne(Applicant, { where: { id: dto.applicantId } });
      if (!applicant) throw new BadRequestException('Unknown applicant');
      validateAgainstProduct(product, BigInt(dto.amountCentavos), dto.tenorMonths);
      const channel = user.role === 'BRANCH_OFFICER' ? 'BRANCH' : 'STAFF';
      return this.insertDraft(m, { applicant, product, amountCentavos: dto.amountCentavos, tenorMonths: dto.tenorMonths, purpose: dto.purpose }, user, { channel, consent: true });
    });
  }

  /**
   * Inserts a DRAFT inside the caller's transaction and logs it. Callers validate the terms first.
   * Intake drafts (PRD F4) start without consent; it is recorded later with recordConsent.
   */
  /**
   * Creates a DRAFT. The creator is a staff user, or a borrower using the customer app (then the case has no
   * staff creator and the history names the borrower).
   */
  async insertDraft(m: EntityManager, d: DraftTerms, creator: AuthUser | CustomerCreator, opts: { channel: Application['channel']; consent: boolean; payload?: Record<string, unknown> }) {
    // In-flight applications keep the ruleset that was live when they were created (PRD F8).
    const ruleset = await this.rulesets.live(m);
    const consentVersion = opts.consent ? CONSENT_VERSION : null;
    const app = await m.save(Application, m.create(Application, {
      reference: `WB-${randomBytes(4).toString('hex').toUpperCase()}`,
      applicant: d.applicant, product: d.product, amountCentavos: d.amountCentavos, tenorMonths: d.tenorMonths, channel: opts.channel, rulesetVersion: ruleset.version,
      purpose: d.purpose, status: 'DRAFT', consentVersion, consentGivenAt: opts.consent ? new Date() : null,
      createdBy: 'customerId' in creator ? null : { id: creator.id } as User,
    }));
    const payload = { amountCentavos: d.amountCentavos, tenorMonths: d.tenorMonths, consentVersion, channel: opts.channel, rulesetVersion: ruleset.version, ...opts.payload };
    if ('customerId' in creator) {
      await m.save(ActivityEvent, m.create(ActivityEvent, {
        applicationId: app.id, actorId: null, actorLabel: `${creator.name} (borrower, customer app)`, action: 'APPLICATION_CREATED', fromStatus: null, toStatus: 'DRAFT',
        payload: { ...payload, customerAccountId: creator.customerId },
      }));
    } else {
      await this.workflow.log(m, app.id, creator, 'APPLICATION_CREATED', null, 'DRAFT', payload);
    }
    return app;
  }

  /** PRD INT-006: records the borrower's consent on a draft captured without it (email or file intake). */
  async recordConsent(id: string, user: AuthUser) {
    await this.getVisible(id, user);
    return this.ds.transaction(async (m) => {
      const app = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
      if (!app || app.status !== 'DRAFT') throw new ConflictException(`Case is ${app?.status}; consent is recorded on drafts`);
      if (app.consentGivenAt) throw new ConflictException('Borrower consent is already recorded');
      app.consentVersion = CONSENT_VERSION;
      app.consentGivenAt = new Date();
      await m.save(Application, app);
      await this.workflow.log(m, id, user, 'CONSENT_RECORDED', 'DRAFT', 'DRAFT', { consentVersion: CONSENT_VERSION });
      return app;
    });
  }

  /**
   * Submits a draft and runs the automated decision.
   * Provider calls happen before the DB transaction (no row lock held across network I/O);
   * the transaction re-checks the status under a row lock, so a double submit decides only once.
   */
  async submit(id: string, user: AuthUser, asOf = new Date()) {
    const pre = await this.getVisible(id, user);
    if (pre.status !== 'DRAFT') throw new ConflictException(`Case is ${pre.status}; only drafts can be submitted`);
    if (!pre.consentGivenAt) throw new ConflictException('Record the borrower’s consent before submitting');
    const scanned = await this.ds.getRepository(DocumentExtraction).findOne({ where: { applicationId: id }, order: { createdAt: 'DESC' } });
    if (scanned && !pre.verifiedIncomeCentavos) throw new ConflictException('A payslip was scanned: confirm the verified income before submitting');
    const appraisedValueCentavos = await appraisedValueForSubmit(this.ds.manager, pre);

    const [bureau, aml] = await Promise.all([
      this.bureau.pull(pre.applicant.id).catch(unavailable),
      this.aml.screen(pre.applicant.id).catch(unavailable),
    ]);

    return this.ds.transaction(async (m) => {
      const app = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
      if (!app || app.status !== 'DRAFT') throw new ConflictException('Case was already submitted');
      Object.assign(app, { applicant: pre.applicant, product: pre.product });
      await this.workflow.transition(m, app, 'SUBMITTED', user, 'APPLICATION_SUBMITTED');

      const inputs: DecisionInputs = {
        asOfDate: asOf.toISOString().slice(0, 10),
        dateOfBirth: pre.applicant.dateOfBirth,
        monthlyIncomeCentavos: pre.applicant.monthlyIncomeCentavos,
        employmentMonths: pre.applicant.employmentMonths,
        amountCentavos: pre.amountCentavos,
        tenorMonths: pre.tenorMonths,
        annualRateBps: pre.product.annualRateBps,
        autoApproveLimitCentavos: pre.product.autoApproveLimitCentavos,
        bureau: 'unavailable' in bureau ? bureau : { bureauScore: bureau.bureauScore, tradelines: bureau.tradelines, existingDefault: bureau.existingDefault, monthlyDebtCentavos: bureau.monthlyDebtCentavos },
        aml: 'unavailable' in aml ? aml : { sanctionsHit: aml.sanctionsHit, watchlist: aml.watchlist },
        verifiedIncomeCentavos: pre.verifiedIncomeCentavos,
        payslipIncomeCentavos: scanned?.extraction.monthlyIncomeCentavos ?? null,
        automationPaused: (await m.findOneByOrFail(LoanProduct, { id: pre.product.id })).automationPaused,
        ruleset: await this.rulesets.byVersion(pre.rulesetVersion, m),
        // Only secured products carry these, so personal-loan decision inputs are unchanged (PRD F5).
        ...(pre.product.secured ? { secured: true, appraisedValueCentavos } : {}),
      };
      const result = decide(inputs);
      // Shadow ruleset (PRD F8): compared with the current LIVE ruleset on the same inputs, with automation on,
      // so the kill switch and older pinned versions don't distort agreement. Stored, never acted on.
      const shadowParams = await this.rulesets.shadow(m);
      const unpaused = { ...inputs, automationPaused: false };
      const shadowResult = shadowParams ? decide(unpaused, shadowParams) : null;
      const baseline = shadowParams ? decide(unpaused, await this.rulesets.live(m)) : null;
      const record = await m.save(DecisionRecord, m.create(DecisionRecord, {
        application: { id } as Application, inputs: inputs as unknown as Record<string, unknown>, ...result,
        shadow: shadowResult && baseline ? {
          version: shadowResult.rulesetVersion, outcome: shadowResult.outcome, score: shadowResult.score, reasonCodes: shadowResult.reasonCodes.map((r) => r.code),
          baselineVersion: baseline.rulesetVersion, baselineOutcome: baseline.outcome,
        } : null,
      }));
      if (result.outcome === 'REFER') app.referredAt = new Date();
      await this.workflow.transition(m, app, OUTCOME_STATUS[result.outcome], 'SYSTEM', 'AUTOMATED_DECISION', {
        decisionId: record.id, outcome: result.outcome, score: result.score, reasonCodes: result.reasonCodes.map((r) => r.code),
      });
      if (result.reasonCodes.some((r) => r.code === 'SANCTIONS_MATCH')) {
        // PRD F6: a sanctions hit is escalated to Compliance automatically, in the same transaction as the decline.
        await m.save(ComplianceEscalation, m.create(ComplianceEscalation, {
          applicationId: id, reasonCodes: result.reasonCodes, watchlist: 'unavailable' in aml ? [] : aml.watchlist, status: 'OPEN',
        }));
        await this.workflow.log(m, id, 'SYSTEM', 'COMPLIANCE_ESCALATED', app.status, app.status, { reason: 'SANCTIONS_MATCH' });
      }
      return { application: app, decision: record };
    });
  }

  /** PRD F3: scan the borrower's payslip (simulated OCR) and flag a gap to declared income. */
  async scanPayslip(id: string, user: AuthUser) {
    const app = await this.getVisible(id, user);
    if (app.status !== 'DRAFT') throw new ConflictException(`Case is ${app.status}; documents are captured on drafts`);
    // PRD INT-006: no processing of the borrower's documents before consent (intake drafts start without it).
    if (!app.consentGivenAt) throw new ConflictException({ statusCode: 409, error: 'CONSENT_REQUIRED', message: 'Record the borrower’s consent before scanning their payslip' });
    let extraction;
    try { extraction = await this.ocr.extract(app.applicant.id); } catch (e) {
      if (!(e instanceof ProviderUnavailableError)) throw e;
      throw new ServiceUnavailableException({ statusCode: 503, error: 'OCR_UNAVAILABLE', message: 'The OCR service did not respond. Scan the payslip again.' });
    }
    const declared = new Decimal(app.applicant.monthlyIncomeCentavos);
    const live = await this.rulesets.byVersion(app.rulesetVersion);
    const mismatch = declared.isZero() || new Decimal(extraction.monthlyIncomeCentavos).minus(declared).abs().div(declared).gt(new Decimal(live.incomeMismatchBps).div(10000));
    return this.ds.transaction(async (m) => {
      const locked = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
      if (!locked || locked.status !== 'DRAFT') throw new ConflictException(`Case is ${locked?.status}; documents are captured on drafts`);
      // A new payslip replaces the evidence, so any income confirmed against the old one must be confirmed again.
      const hadConfirmed = !!locked.verifiedIncomeCentavos;
      locked.verifiedIncomeCentavos = null;
      await m.save(Application, locked);
      const row = await m.save(DocumentExtraction, m.create(DocumentExtraction, { applicationId: id, documentType: 'PAYSLIP', extraction, mismatch, capturedBy: { id: user.id } as User }));
      await this.workflow.log(m, id, user, 'PAYSLIP_SCANNED', 'DRAFT', 'DRAFT', { extractedIncomeCentavos: extraction.monthlyIncomeCentavos, mismatch, source: extraction.source, clearedConfirmedIncome: hadConfirmed });
      return row;
    });
  }

  /** PRD F3: staff confirm the verified income figure; the decision uses it and refers a mismatch. */
  async confirmIncome(id: string, monthlyIncomeCentavos: string, user: AuthUser) {
    await this.getVisible(id, user);
    return this.ds.transaction(async (m) => {
      const app = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
      if (!app || app.status !== 'DRAFT') throw new ConflictException(`Case is ${app?.status}; income is confirmed on drafts`);
      if (!app.consentGivenAt) throw new ConflictException({ statusCode: 409, error: 'CONSENT_REQUIRED', message: 'Record the borrower’s consent before confirming income' });
      const latest = await m.findOne(DocumentExtraction, { where: { applicationId: id }, order: { createdAt: 'DESC' } });
      if (!latest) throw new ConflictException('Scan a payslip before confirming income');
      // Staff can correct the OCR reading downwards, never above it: a typed figure must not inflate income for DTI.
      if (BigInt(monthlyIncomeCentavos) > BigInt(latest.extraction.monthlyIncomeCentavos)) {
        throw new BadRequestException(`Verified income cannot exceed the payslip reading of ₱${peso(latest.extraction.monthlyIncomeCentavos)}`);
      }
      app.verifiedIncomeCentavos = monthlyIncomeCentavos;
      await m.save(Application, app);
      await this.workflow.log(m, id, user, 'INCOME_VERIFIED', 'DRAFT', 'DRAFT', { verifiedIncomeCentavos: monthlyIncomeCentavos });
      return app;
    });
  }

  /** Withdraws a case that has not been approved (PRD WF-012): a draft, or a referral the borrower abandoned. */
  async withdraw(id: string, reason: string, user: AuthUser) {
    await this.getVisible(id, user);
    return this.ds.transaction(async (m) => {
      const app = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
      if (!app) throw new NotFoundException('Case not found');
      await this.workflow.transition(m, app, 'WITHDRAWN', user, 'APPLICATION_WITHDRAWN', { reason });
      return app;
    });
  }

  async list(user: AuthUser) {
    const repo = this.ds.getRepository(Application);
    return repo.find({ where: { status: In(VISIBLE_STATUSES[user.role]) }, order: { updatedAt: 'DESC' } });
  }

  /** Returns 404 for cases outside the caller's role, so their existence is not leaked. */
  async getVisible(id: string, user: AuthUser) {
    const app = await this.ds.getRepository(Application).findOne({ where: { id } });
    if (!app || !VISIBLE_STATUSES[user.role].includes(app.status)) throw new NotFoundException('Case not found');
    return app;
  }

  async detail(id: string, user: AuthUser) {
    const app = await this.getVisible(id, user);
    const [decisions, recommendations, approvals, activity, informationRequests, escalation, documents] = await Promise.all([
      this.ds.getRepository(DecisionRecord).find({ where: { application: { id } }, order: { createdAt: 'DESC' } }),
      this.ds.getRepository(Recommendation).find({ where: { application: { id } }, relations: { preparedBy: true }, order: { createdAt: 'DESC' } }),
      this.ds.getRepository(Approval).find({ where: { application: { id } }, relations: { decidedBy: true }, order: { createdAt: 'DESC' } }),
      this.ds.getRepository(ActivityEvent).find({ where: { applicationId: id }, order: { createdAt: 'ASC' } }),
      this.ds.getRepository(InformationRequest).find({ where: { applicationId: id }, order: { requestedAt: 'ASC' } }),
      this.ds.getRepository(ComplianceEscalation).findOne({ where: { applicationId: id } }),
      this.ds.getRepository(DocumentExtraction).find({ where: { applicationId: id }, order: { createdAt: 'ASC' } }),
    ]);
    return { application: app, decisions, recommendations, approvals, activity, informationRequests, escalation, documents };
  }

  /** Re-runs the engine on the stored inputs and reports whether the stored outcome is reproduced. */
  async reproduce(id: string, decisionId: string, user: AuthUser) {
    await this.getVisible(id, user);
    const rec = await this.ds.getRepository(DecisionRecord).findOne({ where: { id: decisionId, application: { id } } });
    if (!rec) throw new NotFoundException('Decision not found');
    // The ruleset thresholds are stored in the inputs, so any ruleset version reproduces; only a scorecard change can't.
    if (rec.scorecardVersion !== SCORECARD_VERSION) {
      return { reproducible: false, reason: `Stored with ${rec.scorecardVersion}; running ${SCORECARD_VERSION}` };
    }
    const inputs = rec.inputs as unknown as DecisionInputs;
    const again = decide(inputs, inputs.ruleset ?? RULESET_V1);
    const same = again.outcome === rec.outcome && again.score === rec.score && JSON.stringify(again.reasonCodes) === JSON.stringify(rec.reasonCodes);
    return { reproducible: same, stored: { outcome: rec.outcome, score: rec.score }, rerun: { outcome: again.outcome, score: again.score } };
  }
}

interface DraftTerms { applicant: Applicant; product: LoanProduct; amountCentavos: string; tenorMonths: number; purpose: string }

export function validateAgainstProduct(p: LoanProduct, amount: bigint, tenor: number) {
  const errors = productLimitErrors(p, amount, tenor);
  if (errors.length) throw new BadRequestException(errors);
}

export function productLimitErrors(p: LoanProduct, amount: bigint, tenor: number) {
  const errors: string[] = [];
  if (amount < BigInt(p.minAmountCentavos) || amount > BigInt(p.maxAmountCentavos)) {
    errors.push(`Amount must be between ₱${peso(p.minAmountCentavos)} and ₱${peso(p.maxAmountCentavos)}`);
  }
  if (tenor < p.minTenorMonths || tenor > p.maxTenorMonths) {
    errors.push(`Tenor must be between ${p.minTenorMonths} and ${p.maxTenorMonths} months`);
  }
  return errors;
}

function peso(c: string) {
  const v = BigInt(c);
  return `${(v / 100n).toLocaleString('en-PH')}.${(v % 100n).toString().padStart(2, '0')}`;
}

function unavailable(e: unknown): { unavailable: string } {
  if (e instanceof ProviderUnavailableError) return { unavailable: e.mode };
  throw e;
}
