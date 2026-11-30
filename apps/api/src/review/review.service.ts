import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { Application, Approval, DecisionRecord, Recommendation, User } from '../entities';
import { AuthUser } from '../auth/auth.guard';
import { ApplicationsService, validateAgainstProduct } from '../applications/applications.service';
import { assertCounterOfferWithinLtv } from '../home-loan/secured';
import { RulesetsService } from '../rulesets/rulesets.service';
import { RULESET_V1 } from '../decision/decision-engine';
import { WorkflowService } from '../workflow/workflow.service';
import { ApproveDto, EscalateDto, RecommendDto } from './dto';
import { assertMakerChecker, assertNoHardDecline, assertWithinAuthority, checkApproverOverride, checkRecommendationOverride } from './review-rules';

@Injectable()
export class ReviewService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly workflow: WorkflowService,
    private readonly apps: ApplicationsService,
    private readonly rulesets: RulesetsService,
  ) {}

  async recommend(id: string, dto: RecommendDto, user: AuthUser) {
    await this.apps.getVisible(id, user);
    return this.ds.transaction(async (m) => {
      const app = await this.lock(m, id);
      if (!['REFERRED', 'AUTO_DECLINED'].includes(app.status)) throw new ConflictException(`Case is ${app.status}; only referred or auto-declined cases can be recommended`);
      const decision = await this.latestDecision(m, id);
      // PRD F6: a hard policy decline (sanctions, age) is read-only for lending staff; Compliance owns it.
      assertNoHardDecline(decision);
      const { isOverride } = checkRecommendationOverride(decision, dto.action, dto.overrideReasonCode, dto.note);
      if (dto.action === 'COUNTER_OFFER') {
        validateAgainstProduct(app.product, BigInt(dto.counterAmountCentavos!), dto.counterTenorMonths!);
        // Decisions made before F5 stored no cap: fall back to the ruleset's (backfilled) cap, then the policy default.
        const cap = (decision.inputs as { ruleset?: { ltvCapBps?: number } }).ruleset?.ltvCapBps
          ?? (await this.rulesets.byVersion(decision.rulesetVersion, m)).ltvCapBps ?? RULESET_V1.ltvCapBps;
        await assertCounterOfferWithinLtv(m, app, dto.counterAmountCentavos!, cap);
      }

      const rec = await m.save(Recommendation, m.create(Recommendation, {
        application: { id } as Application, action: dto.action,
        counterAmountCentavos: dto.action === 'COUNTER_OFFER' ? dto.counterAmountCentavos! : null,
        counterTenorMonths: dto.action === 'COUNTER_OFFER' ? dto.counterTenorMonths! : null,
        overrideReasonCode: dto.overrideReasonCode ?? null, note: dto.note?.trim() || null,
        preparedBy: { id: user.id } as User,
      }));
      await this.workflow.transition(m, app, 'RECOMMENDED', user, 'RECOMMENDATION_MADE', {
        recommendationId: rec.id, action: dto.action, isOverride, overrideReasonCode: rec.overrideReasonCode,
        counterAmountCentavos: rec.counterAmountCentavos, counterTenorMonths: rec.counterTenorMonths,
      });
      return { application: app, recommendation: rec };
    });
  }

  async decide(id: string, dto: ApproveDto, user: AuthUser) {
    await this.apps.getVisible(id, user);
    return this.ds.transaction(async (m) => {
      const app = await this.lock(m, id);
      if (!['RECOMMENDED', 'ESCALATED'].includes(app.status)) throw new ConflictException(`Case is ${app.status}; there is no recommendation to decide`);
      const rec = await this.latestRecommendation(m, id);
      assertMakerChecker(rec.preparedBy.id, user.id);
      if (dto.decision === 'APPROVE') assertNoHardDecline(await this.latestDecision(m, id));
      const { isOverride } = checkApproverOverride(rec, dto.decision, dto.overrideReasonCode, dto.note);

      const amount = rec.action === 'COUNTER_OFFER' ? rec.counterAmountCentavos! : app.amountCentavos;
      const tenor = rec.action === 'COUNTER_OFFER' ? rec.counterTenorMonths! : app.tenorMonths;
      // Approving always needs authority. Once escalated, deciding either way does: otherwise the approver who
      // escalated (or any lower approver) could decline before the senior approver acts.
      if (dto.decision === 'APPROVE' || app.status === 'ESCALATED') {
        const approver = await m.findOneByOrFail(User, { id: user.id });
        assertWithinAuthority(BigInt(amount), approver.authorityLimitCentavos);
      }
      const approval = await m.save(Approval, m.create(Approval, {
        application: { id } as Application, decision: dto.decision === 'APPROVE' ? 'APPROVED' : 'DECLINED',
        approvedAmountCentavos: amount, approvedTenorMonths: tenor, decidedBy: { id: user.id } as User,
      }));
      await this.workflow.transition(m, app, dto.decision === 'APPROVE' ? 'APPROVED' : 'DECLINED', user,
        dto.decision === 'APPROVE' ? 'APPROVED_BY_APPROVER' : 'DECLINED_BY_APPROVER', {
          approvalId: approval.id, amountCentavos: amount, tenorMonths: tenor, isOverride,
          overrideReasonCode: dto.overrideReasonCode ?? null, note: dto.note?.trim() || null,
        });
      return { application: app, approval };
    });
  }

  async escalate(id: string, dto: EscalateDto, user: AuthUser) {
    await this.apps.getVisible(id, user);
    return this.ds.transaction(async (m) => {
      const app = await this.lock(m, id);
      if (app.status !== 'RECOMMENDED') throw new ConflictException(`Case is ${app.status}; only recommended cases can be escalated`);
      const rec = await this.latestRecommendation(m, id);
      const amount = BigInt(rec.action === 'COUNTER_OFFER' ? rec.counterAmountCentavos! : app.amountCentavos);
      const me = await m.findOneByOrFail(User, { id: user.id });
      if (me.authorityLimitCentavos !== null && amount <= BigInt(me.authorityLimitCentavos)) {
        throw new ForbiddenException('This case is within your authority; decide it instead of escalating');
      }
      await this.workflow.transition(m, app, 'ESCALATED', user, 'ESCALATED_ABOVE_AUTHORITY', { amountCentavos: amount.toString(), note: dto.note?.trim() || null });
      return { application: app };
    });
  }

  private async lock(m: EntityManager, id: string) {
    const locked = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
    if (!locked) throw new ConflictException('Case not found');
    const full = await m.findOneOrFail(Application, { where: { id } });
    Object.assign(locked, { applicant: full.applicant, product: full.product });
    return locked;
  }

  private async latestDecision(m: EntityManager, id: string) {
    return m.findOneOrFail(DecisionRecord, { where: { application: { id } }, order: { createdAt: 'DESC' } });
  }

  private async latestRecommendation(m: EntityManager, id: string) {
    return m.findOneOrFail(Recommendation, { where: { application: { id } }, relations: { preparedBy: true }, order: { createdAt: 'DESC' } });
  }
}
