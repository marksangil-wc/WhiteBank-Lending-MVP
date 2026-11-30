import {
  BadGatewayException, BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Like } from 'typeorm';
import {
  ProviderUnavailableError, REMINDERS_PORT, RemindersPort, RestructureResult, SERVICING_PORT, ServicingPort, ServicingSnapshot,
} from '@whitebank/contracts';
import { ActivityEvent, Application, LoanAccount, User } from '../entities';
import {
  CollectionAction, CollectionCase, Recovery, ReminderDelivery, RestructureProposal, WriteOff,
} from '../entities/modules/collections';
import type { CaseStatus } from '../entities/modules/collections';
import { AuthUser } from '../auth/auth.guard';
import { isUniqueViolation } from '../db/errors';
import { amortize } from '../money/amortization';
import { addMonths } from '../money/dates';
import { Actor } from '../workflow/state-machine';
import { WorkflowService } from '../workflow/workflow.service';
import { CollectionsClock, manila, MAX_CALLS_PER_DAY, withinContactHours } from './clock';
import { assess, daysBetween, REMINDER_STRATEGY } from './delinquency';
import type { ActionDto, ProposeRestructureDto, RecoveryDto } from './dto';

const KEY_RE = /^[A-Za-z0-9-]{8,100}$/;
const PROMISE_WINDOW_DAYS = 30;
const WRITE_OFF_MIN_DPD = 91;

const CASE_STATUSES: CaseStatus[] = ['OPEN', 'CURED', 'RESTRUCTURED', 'WRITTEN_OFF'];

@Injectable()
export class CollectionsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly workflow: WorkflowService,
    private readonly clock: CollectionsClock,
    @Inject(SERVICING_PORT) private readonly servicing: ServicingPort,
    @Inject(REMINDERS_PORT) private readonly reminders: RemindersPort,
  ) {}

  // ---------------- C1: delinquency job ----------------

  /**
   * Reads every booked loan from the servicing feed, computes days past due and bucket, and opens,
   * updates, cures or reopens one collection case per loan. All reads happen before any write,
   * so a servicing outage changes nothing.
   */
  async runDelinquency(actor: Actor = 'SYSTEM') {
    const accounts = await this.ds.getRepository(LoanAccount).createQueryBuilder('la')
      .innerJoin(Application, 'a', 'a.id = la."applicationId"')
      .where('a.status IN (:...s)', { s: ['BOOKED', 'DISBURSED'] }).getMany();
    const snapshots: Array<{ account: LoanAccount; snap: ServicingSnapshot }> = [];
    for (const account of accounts) snapshots.push({ account, snap: await this.call(() => this.servicing.snapshot(account.accountNumber)) });
    const asOf = snapshots[0]?.snap.asOf ?? (await this.call(() => this.servicing.asOf()));

    return this.ds.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['collections:delinquency-run']);
      const summary = { asOf, loansChecked: snapshots.length, opened: 0, updated: 0, cured: 0, reopened: 0 };
      for (const { account, snap } of snapshots) {
        const d = assess(snap);
        const numbers = {
          dpd: d.dpd, bucket: d.bucket, asOf: snap.asOf,
          overdueCentavos: d.overdueCentavos.toString(), outstandingPrincipalCentavos: d.outstandingPrincipalCentavos.toString(),
        };
        const c = await m.findOne(CollectionCase, { where: { loanAccountId: account.id }, lock: { mode: 'pessimistic_write' } });
        if (!c) {
          if (d.dpd === 0) continue;
          const app = await m.findOneOrFail(Application, { where: { id: account.applicationId } });
          const created = await m.save(CollectionCase, m.create(CollectionCase, {
            loanAccountId: account.id, applicationId: account.applicationId, accountNumber: account.accountNumber,
            borrowerName: app.applicant.fullName, status: 'OPEN', ...numbers,
          }));
          await this.log(m, created, actor, 'COLLECTION_CASE_OPENED', { ...numbers });
          summary.opened++;
          continue;
        }
        const before = { status: c.status, bucket: c.bucket };
        Object.assign(c, numbers);
        if (c.status !== 'WRITTEN_OFF') {
          if (d.dpd > 0 && c.status !== 'OPEN') { c.status = 'OPEN'; summary.reopened++; }
          else if (d.dpd === 0 && c.status === 'OPEN') { c.status = 'CURED'; summary.cured++; }
        }
        await m.save(CollectionCase, c);
        summary.updated++;
        if (before.status !== c.status) {
          await this.log(m, c, actor, c.status === 'OPEN' ? 'COLLECTION_CASE_REOPENED' : 'COLLECTION_CASE_CURED', { from: before.status, ...numbers });
        } else if (before.bucket !== c.bucket) {
          await this.log(m, c, actor, 'COLLECTION_BUCKET_CHANGED', { from: before.bucket, ...numbers });
        }
      }
      return summary;
    });
  }

  // ---------------- queue and case ----------------

  /** Paged (max 200 per page) so no reader can pull the whole book in one request; status is allow-listed. */
  async listCases(status?: string, limit = 100, offset = 0) {
    const statuses = status ? status.split(',').map((x) => x.trim()) : [];
    const bad = statuses.filter((x) => !CASE_STATUSES.includes(x as CaseStatus));
    if (bad.length || statuses.length > CASE_STATUSES.length) throw new BadRequestException(`status must be one or more of ${CASE_STATUSES.join(', ')}`);
    const where = statuses.length ? { status: In(statuses) } : {};
    const cases = await this.ds.getRepository(CollectionCase).find({
      where, order: { dpd: 'DESC', borrowerName: 'ASC' }, take: Math.min(Math.max(limit, 1), 200), skip: Math.max(offset, 0),
    });
    const ids = cases.map((c) => c.id);
    const [proposals, writeOffs, promises] = ids.length ? await Promise.all([
      this.ds.getRepository(RestructureProposal).find({ where: { caseId: In(ids), status: 'PENDING' } }),
      this.ds.getRepository(WriteOff).find({ where: { caseId: In(ids), status: 'RECOMMENDED' } }),
      this.ds.getRepository(CollectionAction).find({ where: { caseId: In(ids), type: 'PROMISE_TO_PAY' }, order: { occurredAt: 'DESC' } }),
    ]) : [[], [], []];
    return cases.map((c) => ({ ...c, nextAction: nextAction(c, proposals, writeOffs, promises) }));
  }

  async getCase(id: string) {
    const c = await this.ds.getRepository(CollectionCase).findOne({ where: { id } });
    if (!c) throw new NotFoundException('Collection case not found');
    let servicing: ServicingSnapshot | null = null;
    let servicingError: string | null = null;
    try { servicing = await this.servicing.snapshot(c.accountNumber); } catch (e) {
      if (!(e instanceof ProviderUnavailableError)) throw e;
      servicingError = 'The core servicing feed is unavailable; the schedule cannot be shown right now.';
    }
    const [account, actions, reminders, proposals, writeOffs, activity] = await Promise.all([
      this.ds.getRepository(LoanAccount).findOneOrFail({ where: { id: c.loanAccountId } }),
      this.ds.getRepository(CollectionAction).find({ where: { caseId: id }, order: { occurredAt: 'DESC' } }),
      this.ds.getRepository(ReminderDelivery).find({ where: { caseId: id }, order: { updatedAt: 'DESC' } }),
      this.ds.getRepository(RestructureProposal).find({ where: { caseId: id }, order: { createdAt: 'DESC' } }),
      this.ds.getRepository(WriteOff).find({ where: { caseId: id }, order: { createdAt: 'DESC' } }),
      this.ds.getRepository(ActivityEvent).find({ where: { applicationId: c.applicationId, action: Like('COLLECTION_%') }, order: { createdAt: 'DESC' } }),
    ]);
    const approved = writeOffs.find((w) => w.status === 'APPROVED');
    const recoveries = approved ? await this.ds.getRepository(Recovery).find({ where: { writeOffId: approved.id }, order: { createdAt: 'ASC' } }) : [];
    const now = this.clock.now();
    const callsToday = actions.filter((a) => a.type === 'CALL' && a.contactDay === manila(now).day).length;
    return {
      case: c,
      loan: { accountNumber: account.accountNumber, principalCentavos: account.principalCentavos, annualRateBps: account.annualRateBps, tenorMonths: account.tenorMonths },
      servicing, servicingError,
      totals: servicing ? stringify(assess(servicing)) : null,
      contact: { withinHours: withinContactHours(now), callsToday, maxCallsPerDay: MAX_CALLS_PER_DAY, hours: '08:00–20:00 Asia/Manila' },
      actions, reminders, writeOffs, recoveries, activity,
      // A pending proposal carries a preview of the schedule the core will book, for the old-vs-new view.
      proposals: proposals.map((p) => (p.status === 'PENDING' ? { ...p, newSchedule: preview(p).lines } : p)),
    };
  }

  // ---------------- C2: collector actions and reminders ----------------

  async addAction(id: string, dto: ActionDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const c = await this.lockCase(m, id);
      if (c.status !== 'OPEN') throw new ConflictException(`Case is ${c.status}; actions can only be logged on open cases`);
      const now = this.clock.now();
      const { day } = manila(now);
      const base = { caseId: id, type: dto.type, actorId: user.id, actorName: user.name, occurredAt: now, contactDay: day, outcome: null, promiseAmountCentavos: null, promiseDate: null, note: dto.note ?? null };
      let action: CollectionAction;
      if (dto.type === 'CALL') {
        if (!withinContactHours(now)) {
          throw new ConflictException({ statusCode: 409, error: 'CONTACT_HOURS', message: 'Calls are only allowed between 08:00 and 20:00 Asia/Manila time.' });
        }
        const callsToday = await m.count(CollectionAction, { where: { caseId: id, type: 'CALL', contactDay: day } });
        if (callsToday >= MAX_CALLS_PER_DAY) {
          throw new ConflictException({ statusCode: 409, error: 'CONTACT_LIMIT', message: `This borrower has already been called ${callsToday} times today (limit ${MAX_CALLS_PER_DAY}). Try again tomorrow.` });
        }
        action = m.create(CollectionAction, { ...base, outcome: dto.outcome! });
      } else if (dto.type === 'PROMISE_TO_PAY') {
        const amount = BigInt(dto.amountCentavos!);
        if (amount > BigInt(c.overdueCentavos)) {
          throw new BadRequestException(`Promised amount cannot exceed the overdue amount of ${peso(c.overdueCentavos)}`);
        }
        const ahead = daysBetween(day, dto.promiseDate!);
        if (Number.isNaN(ahead) || ahead < 0 || ahead > PROMISE_WINDOW_DAYS) {
          throw new BadRequestException(`Promise date must be between today (${day}) and ${PROMISE_WINDOW_DAYS} days from today`);
        }
        action = m.create(CollectionAction, { ...base, promiseAmountCentavos: amount.toString(), promiseDate: dto.promiseDate! });
      } else {
        action = m.create(CollectionAction, base);
      }
      const saved = await m.save(CollectionAction, action);
      await this.log(m, c, user, `COLLECTION_${dto.type}_LOGGED`, {
        actionId: saved.id, outcome: saved.outcome, promiseAmountCentavos: saved.promiseAmountCentavos, promiseDate: saved.promiseDate, note: saved.note,
      });
      return saved;
    });
  }

  /**
   * Sends today's reminders for every open case by its bucket strategy. One message per case, channel
   * and day: a re-run skips what was sent and retries what failed. Only within contact hours.
   */
  async runReminders(actor: Actor = 'SYSTEM') {
    const now = this.clock.now();
    if (!withinContactHours(now)) {
      throw new ConflictException({ statusCode: 409, error: 'CONTACT_HOURS', message: 'Reminders are only sent between 08:00 and 20:00 Asia/Manila time.' });
    }
    const { day } = manila(now);
    const cases = await this.ds.getRepository(CollectionCase).find({ where: { status: 'OPEN' } });
    const out = { sentOn: day, sent: 0, failed: 0, skipped: 0 };
    for (const c of cases) {
      if (!c.bucket) continue;
      for (const step of REMINDER_STRATEGY[c.bucket]) {
        const repo = this.ds.getRepository(ReminderDelivery);
        const existing = await repo.findOne({ where: { caseId: c.id, channel: step.channel, sentOn: day } });
        if (existing?.status === 'SENT') { out.skipped++; continue; }
        const row = { caseId: c.id, channel: step.channel, template: step.template, bucket: c.bucket, sentOn: day, attempts: (existing?.attempts ?? 0) + 1 };
        try {
          const r = await this.reminders.send({ idempotencyKey: `rm-${c.id}-${step.channel}-${day}`, recipientRef: c.applicationId, channel: step.channel, template: step.template });
          await repo.upsert({ ...row, status: 'SENT', reference: r.reference, error: null }, ['caseId', 'channel', 'sentOn']);
          await this.ds.transaction((m) => this.log(m, c, actor, 'COLLECTION_REMINDER_SENT', { channel: step.channel, template: step.template, reference: r.reference }));
          out.sent++;
        } catch (e) {
          if (!(e instanceof ProviderUnavailableError)) throw e;
          await repo.upsert({ ...row, status: 'FAILED', reference: null, error: `reminders ${e.mode}` }, ['caseId', 'channel', 'sentOn']);
          await this.ds.transaction((m) => this.log(m, c, actor, 'COLLECTION_REMINDER_FAILED', { channel: step.channel, template: step.template, mode: e.mode }));
          out.failed++;
        }
      }
    }
    return out;
  }

  // ---------------- C3: restructuring ----------------

  async proposeRestructure(id: string, dto: ProposeRestructureDto, user: AuthUser) {
    const pre = await this.ds.getRepository(CollectionCase).findOne({ where: { id } });
    if (!pre) throw new NotFoundException('Collection case not found');
    const snap = await this.call(() => this.servicing.snapshot(pre.accountNumber));
    const d = assess(snap);
    const account = await this.ds.getRepository(LoanAccount).findOneOrFail({ where: { id: pre.loanAccountId } });
    const rate = dto.annualRateBps ?? account.annualRateBps;
    if (rate > account.annualRateBps) throw new BadRequestException(`A restructure cannot raise the rate above the booked ${account.annualRateBps} bps`);
    // Policy floor: a restructure may at most halve the booked rate (deeper concessions need a policy exception).
    const floor = Math.ceil(account.annualRateBps / 2);
    if (rate < floor) throw new BadRequestException(`A restructure cannot cut the rate below ${floor} bps (half the booked ${account.annualRateBps} bps)`);
    if (d.outstandingPrincipalCentavos <= 0n) throw new ConflictException('Nothing is outstanding to restructure');

    return this.ds.transaction(async (m) => {
      const c = await this.lockCase(m, id);
      if (c.status !== 'OPEN') throw new ConflictException(`Case is ${c.status}; only open cases can be restructured`);
      if (await m.count(RestructureProposal, { where: { caseId: id, status: 'PENDING' } })) {
        throw new ConflictException('A restructure proposal is already awaiting approval on this case');
      }
      // A write-off and a restructure are alternatives: only one may be pending at a time.
      if (await m.count(WriteOff, { where: { caseId: id, status: 'RECOMMENDED' } })) {
        throw new ConflictException({ statusCode: 409, error: 'WRITE_OFF_PENDING', message: 'A write-off is awaiting approval on this case; decide it before proposing a restructure.' });
      }
      const p = await m.save(RestructureProposal, m.create(RestructureProposal, {
        caseId: id, status: 'PENDING', principalCentavos: d.outstandingPrincipalCentavos.toString(), tenorMonths: dto.tenorMonths, annualRateBps: rate,
        firstDueDate: addMonths(snap.asOf, 1), reason: dto.reason, proposedById: user.id, proposedByName: user.name,
        decidedById: null, decidedByName: null, decisionNote: null, approvalIdempotencyKey: null, generation: null, closedLines: null, newSchedule: null, decidedAt: null,
      }));
      await this.log(m, c, user, 'COLLECTION_RESTRUCTURE_PROPOSED', { proposalId: p.id, principalCentavos: p.principalCentavos, tenorMonths: p.tenorMonths, annualRateBps: p.annualRateBps, reason: p.reason });
      return { proposal: p, preview: preview(p) };
    });
  }

  /**
   * Checker step: approves and rebooks in the core. Safe to repeat with the same Idempotency-Key:
   * the core is idempotent by a server key fixed per proposal, and the proposal stores the client key.
   * The core refuses (409) if the outstanding principal changed since the proposal.
   */
  async approveRestructure(id: string, pid: string, key: string | undefined, user: AuthUser) {
    assertKey(key);
    const replay = await this.replayRestructure(id, pid, key);
    if (replay) return replay;
    const p = await this.ds.getRepository(RestructureProposal).findOne({ where: { id: pid, caseId: id } });
    if (!p) throw new NotFoundException('Restructure proposal not found');
    if (p.status !== 'PENDING') throw new ConflictException(`Proposal is ${p.status}`);
    await this.assertChecker(p.proposedById, p.principalCentavos, user, 'proposed this restructure');
    const c = await this.ds.getRepository(CollectionCase).findOneOrFail({ where: { id } });
    if (c.status !== 'OPEN') throw new ConflictException(`Case is ${c.status}; only open cases can be restructured`);
    let result: RestructureResult;
    try {
      result = await this.servicing.restructure({
        idempotencyKey: `rs-${p.id}`, accountNumber: c.accountNumber, principalCentavos: p.principalCentavos,
        annualRateBps: p.annualRateBps, tenorMonths: p.tenorMonths, firstDueDate: p.firstDueDate,
      });
    } catch (e) {
      if (!(e instanceof ProviderUnavailableError)) throw e;
      await this.ds.transaction((m) => this.log(m, c, user, 'COLLECTION_RESTRUCTURE_FAILED', { proposalId: p.id, mode: e.mode, idempotencyKey: key }));
      throw new ServiceUnavailableException({
        statusCode: 503, error: 'SERVICING_UNAVAILABLE',
        message: e.mode === 'timeout'
          ? 'The core did not confirm the rebooking in time. Retry with the same Idempotency-Key; it will not rebook twice.'
          : 'The core is unavailable. Nothing was rebooked. Retry with the same Idempotency-Key.',
      });
    }
    assertRestructureReconciles(result, BigInt(p.principalCentavos), p.tenorMonths);

    try {
      return await this.ds.transaction(async (m) => {
        const lc = await this.lockCase(m, id);
        const lp = await m.findOneOrFail(RestructureProposal, { where: { id: pid }, lock: { mode: 'pessimistic_write' } });
        if (lp.status !== 'PENDING') throw new ConflictException(`Proposal is ${lp.status}`);
        // Re-checked under the lock: the case must still be open (not written off while the core call was in flight).
        if (lc.status !== 'OPEN') {
          await this.log(m, lc, user, 'COLLECTION_RESTRUCTURE_ORPHANED', { proposalId: lp.id, caseStatus: lc.status, generation: result.generation });
          throw new ConflictException({ statusCode: 409, error: 'CASE_CHANGED', message: `Case became ${lc.status} while the rebooking was in flight; the core rebooking needs reversal (logged).` });
        }
        Object.assign(lp, {
          status: 'BOOKED', decidedById: user.id, decidedByName: user.name, decidedAt: new Date(), approvalIdempotencyKey: key,
          generation: result.generation, closedLines: result.closedLines, newSchedule: result.newSchedule,
        });
        await m.save(RestructureProposal, lp);
        Object.assign(lc, { status: 'RESTRUCTURED', dpd: 0, bucket: null, overdueCentavos: '0' });
        await m.save(CollectionCase, lc);
        await this.log(m, lc, user, 'COLLECTION_RESTRUCTURE_APPROVED', { proposalId: lp.id, idempotencyKey: key });
        await this.log(m, lc, user, 'COLLECTION_LOAN_REBOOKED', {
          proposalId: lp.id, generation: result.generation, principalCentavos: lp.principalCentavos, tenorMonths: lp.tenorMonths,
          annualRateBps: lp.annualRateBps, closedLines: result.closedLines.length, firstDueDate: lp.firstDueDate,
        });
        return { replayed: false, proposal: lp, case: lc };
      });
    } catch (e) {
      if (isUniqueViolation(e) || e instanceof ConflictException) {
        const again = await this.replayRestructure(id, pid, key);
        if (again) return again;
      }
      throw e;
    }
  }

  async rejectRestructure(id: string, pid: string, note: string, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const c = await this.lockCase(m, id);
      const p = await m.findOne(RestructureProposal, { where: { id: pid, caseId: id }, lock: { mode: 'pessimistic_write' } });
      if (!p) throw new NotFoundException('Restructure proposal not found');
      if (p.status !== 'PENDING') throw new ConflictException(`Proposal is ${p.status}`);
      if (p.proposedById === user.id) throw new ForbiddenException('Maker-checker: you proposed this restructure');
      Object.assign(p, { status: 'REJECTED', decidedById: user.id, decidedByName: user.name, decidedAt: new Date(), decisionNote: note });
      await m.save(RestructureProposal, p);
      await this.log(m, c, user, 'COLLECTION_RESTRUCTURE_REJECTED', { proposalId: p.id, note });
      return p;
    });
  }

  // ---------------- C4: write-off and recoveries ----------------

  async recommendWriteOff(id: string, reason: string, user: AuthUser) {
    const pre = await this.ds.getRepository(CollectionCase).findOne({ where: { id } });
    if (!pre) throw new NotFoundException('Collection case not found');
    const d = assess(await this.call(() => this.servicing.snapshot(pre.accountNumber)));
    return this.ds.transaction(async (m) => {
      const c = await this.lockCase(m, id);
      if (c.status !== 'OPEN') throw new ConflictException(`Case is ${c.status}; only open cases can be written off`);
      // A pending alternative decision is checked before eligibility: it is the more fundamental conflict.
      if (await m.count(WriteOff, { where: { caseId: id, status: 'RECOMMENDED' } })) throw new ConflictException('A write-off is already awaiting approval on this case');
      if (await m.count(RestructureProposal, { where: { caseId: id, status: 'PENDING' } })) {
        throw new ConflictException({ statusCode: 409, error: 'RESTRUCTURE_PENDING', message: 'A restructure is awaiting approval on this case; decide it before recommending a write-off.' });
      }
      if (d.dpd < WRITE_OFF_MIN_DPD) {
        throw new ConflictException({ statusCode: 409, error: 'NOT_ELIGIBLE', message: `Write-off needs ${WRITE_OFF_MIN_DPD}+ days past due (90+ bucket); this loan is ${d.dpd} days past due.` });
      }
      const amount = d.outstandingPrincipalCentavos + d.arrearsInterestCentavos;
      const w = await m.save(WriteOff, m.create(WriteOff, {
        caseId: id, status: 'RECOMMENDED', amountCentavos: amount.toString(), principalCentavos: d.outstandingPrincipalCentavos.toString(), reason, recommendedById: user.id, recommendedByName: user.name,
        decidedById: null, decidedByName: null, decisionNote: null, decidedAt: null,
      }));
      await this.log(m, c, user, 'COLLECTION_WRITE_OFF_RECOMMENDED', { writeOffId: w.id, amountCentavos: w.amountCentavos, dpd: d.dpd, reason });
      return w;
    });
  }

  async decideWriteOff(id: string, decision: 'APPROVE' | 'REJECT', note: string | undefined, user: AuthUser) {
    // The current core position, read before the lock (no lock held across provider I/O).
    const pre = await this.ds.getRepository(CollectionCase).findOne({ where: { id } });
    if (!pre) throw new NotFoundException('Collection case not found');
    const now = decision === 'APPROVE' ? assess(await this.call(() => this.servicing.snapshot(pre.accountNumber))) : null;
    return this.ds.transaction(async (m) => {
      const c = await this.lockCase(m, id);
      const w = await m.findOne(WriteOff, { where: { caseId: id, status: 'RECOMMENDED' }, lock: { mode: 'pessimistic_write' } });
      if (!w) throw new ConflictException('No write-off is awaiting approval on this case');
      if (decision === 'APPROVE') {
        await this.assertChecker(w.recommendedById, w.amountCentavos, user, 'recommended this write-off', m);
        if (c.status !== 'OPEN') throw new ConflictException(`Case is ${c.status}`);
        // Stale if the loan is no longer 90+ DPD or its principal changed (paid down, restructured). Interest moving into
        // arrears as more instalments are missed is expected: the amount is refreshed to today's figure instead.
        const current = now!.outstandingPrincipalCentavos + now!.arrearsInterestCentavos;
        const principalChanged = w.principalCentavos !== null ? w.principalCentavos !== now!.outstandingPrincipalCentavos.toString() : current.toString() !== w.amountCentavos;
        if (now!.dpd < WRITE_OFF_MIN_DPD || principalChanged) {
          Object.assign(w, { status: 'REJECTED', decidedById: user.id, decidedByName: user.name, decidedAt: new Date(), decisionNote: 'Superseded: the loan changed since the recommendation' });
          await m.save(WriteOff, w);
          await this.log(m, c, user, 'COLLECTION_WRITE_OFF_SUPERSEDED', { writeOffId: w.id, recommendedCentavos: w.amountCentavos, currentCentavos: current.toString(), dpd: now!.dpd });
          return { stale: true, writeOff: w, case: c, message: `The recommendation is out of date (now ${now!.dpd} days past due, ${peso(current)} outstanding). It was closed; recommend again if still appropriate.` };
        }
        if (current.toString() !== w.amountCentavos) {
          await this.assertChecker(w.recommendedById, current.toString(), user, 'recommended this write-off', m);
          await this.log(m, c, user, 'COLLECTION_WRITE_OFF_AMOUNT_REFRESHED', { writeOffId: w.id, fromCentavos: w.amountCentavos, toCentavos: current.toString() });
          w.amountCentavos = current.toString();
        }
      } else if (w.recommendedById === user.id) {
        throw new ForbiddenException('Maker-checker: you recommended this write-off');
      }
      Object.assign(w, { status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', decidedById: user.id, decidedByName: user.name, decidedAt: new Date(), decisionNote: note ?? null });
      await m.save(WriteOff, w);
      if (decision === 'APPROVE') { c.status = 'WRITTEN_OFF'; await m.save(CollectionCase, c); }
      await this.log(m, c, user, decision === 'APPROVE' ? 'COLLECTION_WRITE_OFF_APPROVED' : 'COLLECTION_WRITE_OFF_REJECTED', { writeOffId: w.id, amountCentavos: w.amountCentavos, note: note ?? null });
      return { writeOff: w, case: c };
    });
  }

  async recordRecovery(id: string, dto: RecoveryDto, key: string | undefined, user: AuthUser) {
    assertKey(key);
    const existing = await this.ds.getRepository(Recovery).findOne({ where: { idempotencyKey: key } });
    if (existing) return this.replayRecovery(id, existing, dto);
    try {
      return await this.ds.transaction(async (m) => {
        const c = await this.lockCase(m, id);
        const w = await m.findOne(WriteOff, { where: { caseId: id, status: 'APPROVED' } });
        if (!w) throw new ConflictException('Recoveries can only be recorded on a written-off loan');
        const today = manila(this.clock.now()).day;
        if (dto.receivedOn > today) throw new BadRequestException('receivedOn cannot be in the future');
        const sum = (await m.find(Recovery, { where: { writeOffId: w.id } })).reduce((a, r) => a + BigInt(r.amountCentavos), 0n);
        const amount = BigInt(dto.amountCentavos);
        if (sum + amount > BigInt(w.amountCentavos)) {
          throw new BadRequestException(`Recoveries would exceed the written-off amount: ${peso(BigInt(w.amountCentavos) - sum)} remains`);
        }
        const r = await m.save(Recovery, m.create(Recovery, {
          writeOffId: w.id, idempotencyKey: key, amountCentavos: amount.toString(), receivedOn: dto.receivedOn, note: dto.note ?? null,
          recordedById: user.id, recordedByName: user.name,
        }));
        await this.log(m, c, user, 'COLLECTION_RECOVERY_RECORDED', { recoveryId: r.id, amountCentavos: r.amountCentavos, receivedOn: r.receivedOn, totalRecoveredCentavos: (sum + amount).toString() });
        return { replayed: false, recovery: r };
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      return this.replayRecovery(id, await this.ds.getRepository(Recovery).findOneOrFail({ where: { idempotencyKey: key } }), dto);
    }
  }

  // ---------------- helpers ----------------

  /** Writes to the application's activity log, so the loan's whole history stays in one place. */
  async log(m: EntityManager, c: CollectionCase, actor: Actor, action: string, payload: Record<string, unknown>) {
    await this.workflow.log(m, c.applicationId, actor, action, null, null, { caseId: c.id, ...payload });
  }

  private async lockCase(m: EntityManager, id: string) {
    const c = await m.findOne(CollectionCase, { where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!c) throw new NotFoundException('Collection case not found');
    return c;
  }

  /** Maker-checker and authority limit for a consequential collections decision. */
  private async assertChecker(makerId: string, amountCentavos: string, user: AuthUser, what: string, m: EntityManager = this.ds.manager) {
    if (makerId === user.id) throw new ForbiddenException(`Maker-checker: you ${what}, so another user must approve it`);
    const u = await m.findOneOrFail(User, { where: { id: user.id } });
    if (!u.authorityLimitCentavos || BigInt(amountCentavos) > BigInt(u.authorityLimitCentavos)) {
      throw new ForbiddenException({ statusCode: 403, error: 'ABOVE_AUTHORITY', message: `${peso(amountCentavos)} is above your authority limit of ${peso(u.authorityLimitCentavos ?? '0')}; a senior approver must decide.` });
    }
  }

  private async replayRestructure(id: string, pid: string, key: string) {
    const byKey = await this.ds.getRepository(RestructureProposal).findOne({ where: { approvalIdempotencyKey: key } });
    if (byKey && (byKey.id !== pid || byKey.caseId !== id)) throw keyReused();
    const p = byKey ?? await this.ds.getRepository(RestructureProposal).findOne({ where: { id: pid, caseId: id } });
    if (!p || p.status !== 'BOOKED') return null;
    if (p.approvalIdempotencyKey !== key) throw new ConflictException({ statusCode: 409, error: 'ALREADY_RESTRUCTURED', message: 'This proposal was already approved and rebooked by a different request' });
    const c = await this.ds.getRepository(CollectionCase).findOneOrFail({ where: { id } });
    return { replayed: true, proposal: p, case: c };
  }

  /** A replay must be the same request: a reused key with a different amount or date is refused, not silently replayed. */
  private async replayRecovery(id: string, r: Recovery, dto: RecoveryDto) {
    const w = await this.ds.getRepository(WriteOff).findOneOrFail({ where: { id: r.writeOffId } });
    if (w.caseId !== id) throw keyReused();
    if (r.amountCentavos !== dto.amountCentavos || r.receivedOn !== dto.receivedOn) {
      throw new ConflictException({ statusCode: 409, error: 'IDEMPOTENCY_KEY_MISMATCH', message: `This request key already recorded ${peso(r.amountCentavos)} received ${r.receivedOn}; use a new key for a different recovery.` });
    }
    return { replayed: true, recovery: r };
  }

  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch (e) {
      if (!(e instanceof ProviderUnavailableError)) throw e;
      throw new ServiceUnavailableException({ statusCode: 503, error: 'SERVICING_UNAVAILABLE', message: `The core servicing feed is unavailable (${e.mode}). Nothing was changed; try again.` });
    }
  }
}

function nextAction(c: CollectionCase, proposals: RestructureProposal[], writeOffs: WriteOff[], promises: CollectionAction[]): string {
  if (c.status === 'WRITTEN_OFF') return 'Record recoveries';
  if (c.status !== 'OPEN') return '—';
  if (writeOffs.some((w) => w.caseId === c.id)) return 'Write-off awaiting approval';
  if (proposals.some((p) => p.caseId === c.id)) return 'Restructure awaiting approval';
  const ptp = promises.find((p) => p.caseId === c.id && p.promiseDate && p.promiseDate >= c.asOf);
  if (ptp) return `Check promise to pay due ${ptp.promiseDate}`;
  if (c.bucket === '90+') return 'Consider write-off';
  if (c.bucket === '61-90') return 'Call; consider restructure';
  return 'Call borrower';
}

function preview(p: RestructureProposal) {
  const s = amortize(BigInt(p.principalCentavos), p.annualRateBps, p.tenorMonths);
  return {
    instalmentCentavos: s.instalment.toString(), totalInterestCentavos: s.totalInterest.toString(),
    lines: s.lines.map((l) => ({ seq: l.seq, dueDate: addMonths(p.firstDueDate, l.seq - 1), principalCentavos: l.principal.toString(), interestCentavos: l.interest.toString(), totalCentavos: l.total.toString() })),
  };
}

function stringify(d: ReturnType<typeof assess>) {
  return {
    dpd: d.dpd, bucket: d.bucket, overdueCentavos: d.overdueCentavos.toString(),
    outstandingPrincipalCentavos: d.outstandingPrincipalCentavos.toString(), arrearsInterestCentavos: d.arrearsInterestCentavos.toString(),
  };
}

/** Lending verifies the core's rebooking: the closed lines' unpaid principal equals the new principal, and the new schedule sums to it. */
export function assertRestructureReconciles(r: RestructureResult, principal: bigint, tenor: number) {
  const closedOwed = r.closedLines.reduce((a, l) => {
    const toPrincipal = BigInt(l.paidCentavos) - BigInt(l.interestCentavos);
    return a + BigInt(l.principalCentavos) - (toPrincipal > 0n ? toPrincipal : 0n);
  }, 0n);
  const sp = r.newSchedule.reduce((a, l) => a + BigInt(l.principalCentavos), 0n);
  const lineOk = r.newSchedule.every((l) => BigInt(l.totalCentavos) === BigInt(l.principalCentavos) + BigInt(l.interestCentavos));
  if (closedOwed !== principal || sp !== principal || r.newSchedule.length !== tenor || !lineOk) {
    throw new BadGatewayException('Core returned a restructure that does not reconcile to the outstanding principal; not recorded');
  }
}

/** ₱ display for error messages (integer centavos, no float math). */
function peso(c: string | bigint) {
  const v = BigInt(c);
  return `₱${(v / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(v % 100n).toString().padStart(2, '0')}`;
}

function keyReused() {
  return new ConflictException({ statusCode: 409, error: 'IDEMPOTENCY_KEY_REUSED', message: 'This Idempotency-Key was already used for a different request. Use a new key.' });
}

function assertKey(key: string | undefined): asserts key is string {
  if (!key || !KEY_RE.test(key)) throw new BadRequestException('Idempotency-Key header is required (8–100 letters, digits or dashes)');
}
