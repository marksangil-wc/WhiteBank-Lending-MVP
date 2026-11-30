import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { isUniqueViolation } from '../db/errors';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AuthUser } from '../auth/auth.guard';
import { decide, DecisionInputs, RULESET_V1, RulesetParams } from '../decision/decision-engine';
import { Application, ConfigEvent, DecisionRecord, LoanProduct, Ruleset, User } from '../entities';

export type EditableParams = Omit<RulesetParams, 'version'>;

/** Sanity bounds so a typo can't publish a nonsense policy. */
export function validateParams(p: EditableParams) {
  const e: string[] = [];
  const int = (k: keyof EditableParams, min: number, max: number) => {
    const v = p[k] ?? Number.NaN;
    if (!Number.isInteger(v) || v < min || v > max) e.push(`${k} must be a whole number from ${min} to ${max}`);
  };
  int('ageMin', 18, 70); int('ageMax', 21, 80); int('dtiCapBps', 1000, 8000); int('thinFileTradelines', 0, 20);
  int('approveFrom', 300, 900); int('referFrom', 300, 900); int('incomeMismatchBps', 100, 5000);
  if (p.ltvCapBps !== undefined) int('ltvCapBps', 1000, 10000);
  if (p.ageMin >= p.ageMax) e.push('ageMin must be below ageMax');
  if (p.referFrom >= p.approveFrom) e.push('referFrom must be below approveFrom');
  if (e.length) throw new BadRequestException(e);
}

@Injectable()
export class RulesetsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  list() { return this.ds.getRepository(Ruleset).find({ order: { createdAt: 'DESC' } }); }

  async live(m: EntityManager = this.ds.manager): Promise<RulesetParams> {
    const r = await m.findOne(Ruleset, { where: { status: 'LIVE' } });
    return r?.params ?? RULESET_V1;
  }
  async shadow(m: EntityManager = this.ds.manager): Promise<RulesetParams | null> {
    return (await m.findOne(Ruleset, { where: { status: 'SHADOW' } }))?.params ?? null;
  }
  async byVersion(version: string, m: EntityManager = this.ds.manager): Promise<RulesetParams> {
    const r = await m.findOne(Ruleset, { where: { version } });
    if (r) return r.params;
    if (version === RULESET_V1.version) return RULESET_V1;
    throw new ConflictException(`Ruleset ${version} not found`);
  }

  async create(params: EditableParams, notes: string, user: AuthUser) {
    validateParams(params);
    return this.ds.transaction(async (m) => {
      // Serialise version numbering so two drafts created at once get different names.
      await m.query(`SELECT pg_advisory_xact_lock(hashtext('rulesets.version'))`);
      const count = await m.count(Ruleset);
      const version = `ruleset-v${count + 1}`;
      // A draft that leaves out the LTV cap inherits the live one, so publishing it can't silently drop the LTV rule.
      if (params.ltvCapBps === undefined) {
        const live = await this.live(m);
        if (live.ltvCapBps !== undefined) params = { ...params, ltvCapBps: live.ltvCapBps };
      }
      const r = await m.save(Ruleset, m.create(Ruleset, { version, params: { ...params, version }, status: 'DRAFT', notes, createdBy: { id: user.id } as User, testReport: null }));
      await this.audit(m, user, 'RULESET_DRAFTED', { version, params });
      return r;
    });
  }

  /** Test harness (PRD DEC-005): replays every stored decision with the draft thresholds and compares outcomes. */
  async test(id: string, user: AuthUser) {
    const r = await this.get(id);
    if (r.status !== 'DRAFT') throw new ConflictException(`Ruleset is ${r.status}; only drafts are tested`);
    const decisions = await this.ds.getRepository(DecisionRecord).find({ relations: { application: true }, order: { createdAt: 'ASC' } });
    const transitions: Record<string, number> = {};
    const samples: Array<{ reference: string; from: string; to: string }> = [];
    let changed = 0;
    for (const d of decisions) {
      // Compare thresholds only: a decision recorded while the kill switch was on is replayed with automation on.
      const inputs = { ...(d.inputs as unknown as DecisionInputs), automationPaused: false };
      const before = decide(inputs).outcome;
      const after = decide(inputs, r.params).outcome;
      if (before !== after) {
        changed++;
        const k = `${before} → ${after}`;
        transitions[k] = (transitions[k] ?? 0) + 1;
        if (samples.length < 10) samples.push({ reference: d.application.reference, from: before, to: after });
      }
    }
    const report = { total: decisions.length, changed, unchanged: decisions.length - changed, transitions, samples, testedAt: new Date().toISOString() };
    await this.ds.transaction(async (m) => {
      await m.update(Ruleset, { id: r.id }, { testReport: report });
      await this.audit(m, user, 'RULESET_TESTED', { version: r.version, total: report.total, changed });
    });
    return report;
  }

  async submit(id: string, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const r = await this.lock(m, id);
      if (r.status !== 'DRAFT') throw new ConflictException(`Ruleset is ${r.status}`);
      const who = await m.findOneOrFail(Ruleset, { where: { id }, relations: { createdBy: true } });
      if (who.createdBy?.id !== user.id) throw new ForbiddenException('Only the drafter can submit their draft');
      if (!r.testReport) throw new ConflictException('Run the test harness before submitting for approval');
      r.status = 'PENDING_APPROVAL';
      await m.save(Ruleset, r);
      await this.audit(m, user, 'RULESET_SUBMITTED', { version: r.version });
      return r;
    });
  }

  /** Maker-checker publish: a second credit-risk user approves into SHADOW (observe only) or LIVE. */
  async approve(id: string, mode: 'SHADOW' | 'LIVE', user: AuthUser) {
    try {
      return await this.ds.transaction(async (m) => {
        const r = await this.lock(m, id);
        const allowed = mode === 'LIVE' ? ['PENDING_APPROVAL', 'SHADOW'] : ['PENDING_APPROVAL'];
        if (!allowed.includes(r.status)) throw new ConflictException(`Ruleset is ${r.status}; cannot make it ${mode}`);
        const who = await m.findOneOrFail(Ruleset, { where: { id }, relations: { createdBy: true, approvedBy: true } });
        if (who.createdBy?.id === user.id) throw new ForbiddenException('Maker-checker: you drafted this ruleset, so another credit-risk user must approve it');
        if (r.status === 'SHADOW' && who.approvedBy?.id === user.id) {
          throw new ForbiddenException('Maker-checker: you approved the shadow run, so a different credit-risk user must make it live');
        }
        // Lock the row being replaced so concurrent approvals queue; the partial unique index is the backstop.
        await m.find(Ruleset, { where: { status: mode }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
        await m.update(Ruleset, { status: mode }, { status: 'RETIRED' });
        Object.assign(r, { status: mode, approvedBy: { id: user.id } as User, approvedAt: new Date() });
        await m.save(Ruleset, r);
        await this.audit(m, user, mode === 'LIVE' ? 'RULESET_PUBLISHED_LIVE' : 'RULESET_PUBLISHED_SHADOW', { version: r.version });
        return r;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException(`Another ruleset was made ${mode} at the same time; reload and try again`);
      throw e;
    }
  }

  /** The drafter may withdraw their own DRAFT; once submitted, only another credit-risk user can reject it. */
  async reject(id: string, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const r = await this.lock(m, id);
      if (!['DRAFT', 'PENDING_APPROVAL', 'SHADOW'].includes(r.status)) throw new ConflictException(`Ruleset is ${r.status}`);
      const who = await m.findOneOrFail(Ruleset, { where: { id }, relations: { createdBy: true } });
      const mine = who.createdBy?.id === user.id;
      if (r.status === 'DRAFT' && !mine) throw new ForbiddenException('Only the drafter can withdraw a draft');
      if (r.status !== 'DRAFT' && mine) throw new ForbiddenException('Maker-checker: another credit-risk user must reject a submitted ruleset');
      r.status = 'REJECTED';
      await m.save(Ruleset, r);
      await this.audit(m, user, 'RULESET_REJECTED', { version: r.version });
      return r;
    });
  }

  /** Shadow report (PRD AIS-006): how often the shadow ruleset agreed with the live outcome on real decisions. */
  async shadowReport(id: string) {
    const r = await this.get(id);
    const rows = await this.ds.getRepository(DecisionRecord).createQueryBuilder('d')
      .where(`d.shadow ->> 'version' = :v`, { v: r.version }).getMany();
    // Compare against the live ruleset's outcome on the same inputs (stored at decision time), not the acted-on outcome.
    const base = (d: DecisionRecord) => d.shadow?.baselineOutcome ?? d.outcome;
    const agree = rows.filter((d) => d.shadow?.outcome === base(d)).length;
    const pairs: Record<string, number> = {};
    for (const d of rows) if (d.shadow && d.shadow.outcome !== base(d)) pairs[`${base(d)} → ${d.shadow.outcome}`] = (pairs[`${base(d)} → ${d.shadow.outcome}`] ?? 0) + 1;
    return { version: r.version, decisions: rows.length, agree, disagree: rows.length - agree, disagreements: pairs };
  }

  /** Kill switch (PRD F8): instantly sends every new decision for a product to manual review. */
  async setKillSwitch(productId: string, paused: boolean, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const p = await m.findOne(LoanProduct, { where: { id: productId } });
      if (!p) throw new NotFoundException('Product not found');
      p.automationPaused = paused;
      await m.save(LoanProduct, p);
      await this.audit(m, user, paused ? 'KILL_SWITCH_ON' : 'KILL_SWITCH_OFF', { product: p.code });
      return p;
    });
  }

  events() { return this.ds.getRepository(ConfigEvent).find({ order: { createdAt: 'DESC' }, take: 50 }); }

  /**
   * Undecided applications per pinned ruleset version. Only drafts count: the version is consumed when the case is
   * submitted and decided (submit is synchronous), after which the decision record carries its own thresholds.
   */
  async inFlight() {
    const rows = await this.ds.getRepository(Application).createQueryBuilder('a')
      .select('a.rulesetVersion', 'version').addSelect('COUNT(*)', 'count')
      .where('a.status IN (:...s)', { s: ['DRAFT'] }).groupBy('a.rulesetVersion').getRawMany<{ version: string; count: string }>();
    return rows.map((r) => ({ version: r.version, drafts: Number(r.count) }));
  }

  private async get(id: string) {
    const r = await this.ds.getRepository(Ruleset).findOne({ where: { id } });
    if (!r) throw new NotFoundException('Ruleset not found');
    return r;
  }
  private async lock(m: EntityManager, id: string) {
    const r = await m.findOne(Ruleset, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
    if (!r) throw new NotFoundException('Ruleset not found');
    return r;
  }
  private async audit(m: EntityManager, user: AuthUser, action: string, payload: Record<string, unknown>) {
    await m.save(ConfigEvent, m.create(ConfigEvent, { action, actorId: user.id, actorLabel: `${user.name} (${user.role})`, payload }));
  }
}
