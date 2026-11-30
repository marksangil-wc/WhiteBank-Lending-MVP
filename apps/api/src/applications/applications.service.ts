import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, In } from 'typeorm';
import {
  BUREAU_PORT, BureauPort, KYC_AML_PORT, KycAmlPort, ProviderUnavailableError,
} from '@whitebank/contracts';
import { ActivityEvent, Applicant, Application, Approval, ComplianceEscalation, DecisionRecord, InformationRequest, LoanProduct, Recommendation, User } from '../entities';
import { decide, DecisionInputs, RULESET_VERSION, SCORECARD_VERSION } from '../decision/decision-engine';
import { AuthUser } from '../auth/auth.guard';
import { VISIBLE_STATUSES } from '../workflow/state-machine';
import { WorkflowService } from '../workflow/workflow.service';
import { CreateApplicationDto } from './dto';
import { CONSENT_VERSION } from '../offers/terms';

const OUTCOME_STATUS = { AUTO_APPROVE: 'AUTO_APPROVED', REFER: 'REFERRED', AUTO_DECLINE: 'AUTO_DECLINED' } as const;

@Injectable()
export class ApplicationsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly workflow: WorkflowService,
    @Inject(BUREAU_PORT) private readonly bureau: BureauPort,
    @Inject(KYC_AML_PORT) private readonly aml: KycAmlPort,
  ) {}

  async create(dto: CreateApplicationDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const product = await m.findOne(LoanProduct, { where: { id: dto.productId } });
      if (!product) throw new BadRequestException('Unknown loan product');
      const applicant = await m.findOne(Applicant, { where: { id: dto.applicantId } });
      if (!applicant) throw new BadRequestException('Unknown applicant');
      validateAgainstProduct(product, BigInt(dto.amountCentavos), dto.tenorMonths);

      const app = await m.save(Application, m.create(Application, {
        reference: `WB-${randomBytes(4).toString('hex').toUpperCase()}`,
        applicant, product, amountCentavos: dto.amountCentavos, tenorMonths: dto.tenorMonths,
        purpose: dto.purpose, status: 'DRAFT', consentVersion: CONSENT_VERSION, consentGivenAt: new Date(), createdBy: { id: user.id } as User,
      }));
      await this.workflow.log(m, app.id, user, 'APPLICATION_CREATED', null, 'DRAFT', { amountCentavos: dto.amountCentavos, tenorMonths: dto.tenorMonths, consentVersion: CONSENT_VERSION });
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
      };
      const result = decide(inputs);
      const record = await m.save(DecisionRecord, m.create(DecisionRecord, {
        application: { id } as Application, inputs: inputs as unknown as Record<string, unknown>, ...result,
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
    const [decisions, recommendations, approvals, activity, informationRequests, escalation] = await Promise.all([
      this.ds.getRepository(DecisionRecord).find({ where: { application: { id } }, order: { createdAt: 'DESC' } }),
      this.ds.getRepository(Recommendation).find({ where: { application: { id } }, relations: { preparedBy: true }, order: { createdAt: 'DESC' } }),
      this.ds.getRepository(Approval).find({ where: { application: { id } }, relations: { decidedBy: true }, order: { createdAt: 'DESC' } }),
      this.ds.getRepository(ActivityEvent).find({ where: { applicationId: id }, order: { createdAt: 'ASC' } }),
      this.ds.getRepository(InformationRequest).find({ where: { applicationId: id }, order: { requestedAt: 'ASC' } }),
      this.ds.getRepository(ComplianceEscalation).findOne({ where: { applicationId: id } }),
    ]);
    return { application: app, decisions, recommendations, approvals, activity, informationRequests, escalation };
  }

  /** Re-runs the engine on the stored inputs and reports whether the stored outcome is reproduced. */
  async reproduce(id: string, decisionId: string, user: AuthUser) {
    await this.getVisible(id, user);
    const rec = await this.ds.getRepository(DecisionRecord).findOne({ where: { id: decisionId, application: { id } } });
    if (!rec) throw new NotFoundException('Decision not found');
    if (rec.rulesetVersion !== RULESET_VERSION || rec.scorecardVersion !== SCORECARD_VERSION) {
      return { reproducible: false, reason: `Stored with ${rec.rulesetVersion}/${rec.scorecardVersion}; running ${RULESET_VERSION}/${SCORECARD_VERSION}` };
    }
    const again = decide(rec.inputs as unknown as DecisionInputs);
    const same = again.outcome === rec.outcome && again.score === rec.score && JSON.stringify(again.reasonCodes) === JSON.stringify(rec.reasonCodes);
    return { reproducible: same, stored: { outcome: rec.outcome, score: rec.score }, rerun: { outcome: again.outcome, score: again.score } };
  }
}

export function validateAgainstProduct(p: LoanProduct, amount: bigint, tenor: number) {
  const errors: string[] = [];
  if (amount < BigInt(p.minAmountCentavos) || amount > BigInt(p.maxAmountCentavos)) {
    errors.push(`Amount must be between ₱${peso(p.minAmountCentavos)} and ₱${peso(p.maxAmountCentavos)}`);
  }
  if (tenor < p.minTenorMonths || tenor > p.maxTenorMonths) {
    errors.push(`Tenor must be between ${p.minTenorMonths} and ${p.maxTenorMonths} months`);
  }
  if (errors.length) throw new BadRequestException(errors);
}

function peso(c: string) { return (BigInt(c) / 100n).toLocaleString('en-PH'); }

function unavailable(e: unknown): { unavailable: string } {
  if (e instanceof ProviderUnavailableError) return { unavailable: e.mode };
  throw e;
}
