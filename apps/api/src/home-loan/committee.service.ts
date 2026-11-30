import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { Application, Approval, DecisionRecord, Recommendation, User } from '../entities';
import { CommitteeReview, CommitteeVote } from '../entities/modules/home-loan';
import { AuthUser } from '../auth/auth.guard';
import { isUniqueViolation } from '../db/errors';
import { ApplicationsService } from '../applications/applications.service';
import { assertNoHardDecline } from '../review/review-rules';
import { WorkflowService } from '../workflow/workflow.service';
import { COMMITTEE_QUORUM, combinedConditions, committeeMinutes, committeeOutcome, VoteLine } from './committee-rules';
import { CommitteeVoteDto } from './dto';

@Injectable()
export class CommitteeService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly workflow: WorkflowService,
    private readonly apps: ApplicationsService,
  ) {}

  async get(id: string, user: AuthUser) {
    await this.apps.getVisible(id, user);
    const review = await this.ds.getRepository(CommitteeReview).findOne({ where: { applicationId: id } });
    const votes = review ? await this.ds.getRepository(CommitteeVote).find({ where: { reviewId: review.id }, order: { createdAt: 'ASC' } }) : [];
    return { review, votes, quorum: COMMITTEE_QUORUM };
  }

  /**
   * An approver sends a recommended or escalated case to the credit committee when the amount to approve is above
   * every individual approver's authority. Smaller cases keep the single-approver flow.
   */
  async refer(id: string, user: AuthUser) {
    await this.apps.getVisible(id, user);
    try {
      return await this.ds.transaction(async (m) => {
        const app = await this.lock(m, id);
        if (!['RECOMMENDED', 'ESCALATED'].includes(app.status)) throw new ConflictException(`Case is ${app.status}; only recommended or escalated cases go to committee`);
        const rec = await this.latestRecommendation(m, id);
        if (rec.action === 'DECLINE') throw new ConflictException('The recommendation is to decline; an approver decides it, no committee needed');
        assertNoHardDecline(await m.findOneOrFail(DecisionRecord, { where: { application: { id } }, order: { createdAt: 'DESC' } }));
        const amount = rec.action === 'COUNTER_OFFER' ? rec.counterAmountCentavos! : app.amountCentavos;
        const tenor = rec.action === 'COUNTER_OFFER' ? rec.counterTenorMonths! : app.tenorMonths;

        const approvers = await m.find(User, { where: { role: 'APPROVER' } });
        const top = approvers.reduce((max, u) => (u.authorityLimitCentavos && BigInt(u.authorityLimitCentavos) > max ? BigInt(u.authorityLimitCentavos) : max), 0n);
        if (BigInt(amount) <= top) throw new ConflictException('An individual approver has authority for this amount; decide or escalate it instead');
        if (approvers.filter((u) => u.id !== rec.preparedBy.id).length < COMMITTEE_QUORUM) {
          throw new ConflictException(`The committee needs ${COMMITTEE_QUORUM} eligible approvers`);
        }

        const review = await m.save(CommitteeReview, m.create(CommitteeReview, {
          applicationId: id, quorum: COMMITTEE_QUORUM, status: 'OPEN', amountCentavos: amount, tenorMonths: tenor,
          conditions: null, minutes: null, referredBy: { id: user.id } as User, decidedAt: null,
        }));
        await this.workflow.transition(m, app, 'COMMITTEE_REVIEW', user, 'REFERRED_TO_COMMITTEE', { reviewId: review.id, amountCentavos: amount, tenorMonths: tenor, quorum: COMMITTEE_QUORUM });
        return { application: app, review };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('This case was already referred to committee');
      throw e;
    }
  }

  /**
   * One vote per member. The case row is locked for the whole vote, so concurrent final votes serialise:
   * exactly one of them reaches quorum and decides; any later vote finds the case decided (409).
   */
  async vote(id: string, dto: CommitteeVoteDto, user: AuthUser) {
    await this.apps.getVisible(id, user);
    try {
      return await this.ds.transaction(async (m) => {
        const app = await this.lock(m, id);
        if (app.status !== 'COMMITTEE_REVIEW') throw new ConflictException(`Case is ${app.status}; the committee is not voting on it`);
        const review = await m.findOneOrFail(CommitteeReview, { where: { applicationId: id } });
        const rec = await this.latestRecommendation(m, id);
        if (rec.preparedBy.id === user.id) throw new ForbiddenException('Maker-checker: you recommended this case, so you cannot vote on it');
        if (await m.exists(CommitteeVote, { where: { reviewId: review.id, memberId: user.id } })) throw alreadyVoted();

        const conditions = dto.conditions?.trim() || null;
        await m.save(CommitteeVote, m.create(CommitteeVote, { reviewId: review.id, memberId: user.id, vote: dto.vote, conditions }));
        await this.workflow.log(m, id, user, 'COMMITTEE_VOTE_CAST', app.status, app.status, { reviewId: review.id, vote: dto.vote, conditions });

        const votes = await m.find(CommitteeVote, { where: { reviewId: review.id }, order: { createdAt: 'ASC' } });
        const outcome = committeeOutcome(votes, review.quorum);
        if (!outcome) return { application: app, review, votes };
        return this.close(m, app, review, rec, votes, outcome, user);
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw alreadyVoted();
      throw e;
    }
  }

  private async close(m: EntityManager, app: Application, review: CommitteeReview, rec: Recommendation, votes: CommitteeVote[], outcome: 'APPROVED' | 'DECLINED', user: AuthUser) {
    const lines: VoteLine[] = votes.map((v) => ({ memberName: v.member.name, vote: v.vote, conditions: v.conditions, at: v.createdAt }));
    const decidedAt = new Date();
    review.status = outcome;
    review.decidedAt = decidedAt;
    review.conditions = outcome === 'APPROVED' ? combinedConditions(lines) : null;
    review.minutes = committeeMinutes({
      reference: app.reference, applicantName: app.applicant.fullName, amountCentavos: review.amountCentavos, tenorMonths: review.tenorMonths,
      quorum: review.quorum, referredBy: review.referredBy.name, recommendedBy: rec.preparedBy.name, votes: lines, outcome, decidedAt,
    });
    await m.save(CommitteeReview, review);
    // The approval carries the committee's terms, so offer and booking work exactly as for a single approver.
    const approval = await m.save(Approval, m.create(Approval, {
      application: { id: app.id } as Application, decision: outcome, approvedAmountCentavos: review.amountCentavos,
      approvedTenorMonths: review.tenorMonths, decidedBy: { id: user.id } as User,
    }));
    await this.workflow.transition(m, app, outcome, user, outcome === 'APPROVED' ? 'APPROVED_BY_COMMITTEE' : 'DECLINED_BY_COMMITTEE', {
      reviewId: review.id, approvalId: approval.id, amountCentavos: review.amountCentavos, tenorMonths: review.tenorMonths,
      votes: lines.map((l) => ({ member: l.memberName, vote: l.vote })), conditions: review.conditions,
    });
    return { application: app, review, votes };
  }

  private async lock(m: EntityManager, id: string) {
    const locked = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
    if (!locked) throw new NotFoundException('Case not found');
    const full = await m.findOneOrFail(Application, { where: { id } });
    Object.assign(locked, { applicant: full.applicant, product: full.product });
    return locked;
  }

  private latestRecommendation(m: EntityManager, id: string) {
    return m.findOneOrFail(Recommendation, { where: { application: { id } }, relations: { preparedBy: true }, order: { createdAt: 'DESC' } });
  }
}

function alreadyVoted() {
  return new ConflictException({ statusCode: 409, error: 'ALREADY_VOTED', message: 'You have already voted on this case' });
}
