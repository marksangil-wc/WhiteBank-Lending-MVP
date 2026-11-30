import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  ProviderUnavailableError, RestructureRequest, RestructureResult, ServicingLine, ServicingPort, ServicingSnapshot,
} from '@whitebank/contracts';
import { SimCoreLoan } from '../entities';
import { SimServicingClock, SimServicingLine, SimServicingRestructure } from '../entities/modules/collections';
import { isUniqueViolation } from '../db/errors';
import { amortize } from '../money/amortization';
import { addMonths } from '../money/dates';
import { SimulationControl } from '../simulators/simulation-control.service';
import { principalOwed } from './delinquency';

/**
 * SIMULATED core servicing feed. The core owns the loan after booking: it holds the instalments,
 * settles each by auto-debit on its due date unless the debit failed ("missed"), applies payments,
 * and rebooks a restructured schedule (idempotent by key).
 * Modes: outage → nothing read or changed; timeout → a restructure is applied but the reply is lost.
 */
@Injectable()
export class SimulatedServicingAdapter implements ServicingPort {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly sim: SimulationControl) {}

  async asOf(): Promise<string> {
    await this.sim.guard('servicing');
    return this.readAsOf(this.ds.manager);
  }

  async snapshot(accountNumber: string): Promise<ServicingSnapshot> {
    await this.sim.guard('servicing');
    return this.ds.transaction(async (m) => this.read(m, accountNumber));
  }

  async restructure(req: RestructureRequest): Promise<RestructureResult> {
    const mode = this.sim.get('servicing');
    if (mode === 'outage') throw new ProviderUnavailableError('servicing', 'outage');
    const result = await this.applyRestructure(req);
    if (mode === 'timeout') throw new ProviderUnavailableError('servicing', 'timeout');
    return result;
  }

  // ---- demo controls (not part of the port; a real core feeds these events) ----

  async setAsOf(asOf: string) {
    await this.sim.guard('servicing');
    await this.ds.getRepository(SimServicingClock).upsert({ id: 1, asOf }, ['id']);
    return asOf;
  }

  /** Marks instalments as missed (auto-debit failed). Only unpaid instalments of the current schedule. */
  async markMissed(accountNumber: string, seqs: number[]) {
    await this.sim.guard('servicing');
    return this.ds.transaction(async (m) => {
      const s = await this.read(m, accountNumber);
      const current = await this.currentLines(m, accountNumber, s.generation);
      const bad = seqs.filter((q) => !current.some((l) => l.seq === q && BigInt(l.paidCentavos) === 0n));
      if (bad.length) throw new BadRequestException(`Instalment(s) ${bad.join(', ')} do not exist on the current schedule or already have payments`);
      await m.update(SimServicingLine, { accountNumber, generation: s.generation, seq: In(seqs) }, { missed: true });
      return this.read(m, accountNumber);
    });
  }

  /** Applies a payment to missed instalments, oldest first. Paying more than the arrears is refused. */
  async recordPayment(accountNumber: string, amountCentavos: bigint) {
    await this.sim.guard('servicing');
    return this.ds.transaction(async (m) => {
      const s = await this.read(m, accountNumber);
      const missed = s.lines.filter((l) => l.status === 'MISSED').sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      const arrears = missed.reduce((a, l) => a + BigInt(l.totalCentavos) - BigInt(l.paidCentavos), 0n);
      if (amountCentavos > arrears) throw new BadRequestException(`Payment exceeds the arrears of ${arrears} centavos`);
      let left = amountCentavos;
      for (const l of missed) {
        if (left === 0n) break;
        const due = BigInt(l.totalCentavos) - BigInt(l.paidCentavos);
        const applied = left < due ? left : due;
        left -= applied;
        await m.update(SimServicingLine, { accountNumber, generation: s.generation, seq: l.seq }, { paidCentavos: (BigInt(l.paidCentavos) + applied).toString() });
      }
      return this.read(m, accountNumber);
    });
  }

  // ---- internals ----

  private async readAsOf(m: EntityManager) {
    const c = await m.findOne(SimServicingClock, { where: { id: 1 } });
    return c?.asOf ?? new Date().toISOString().slice(0, 10);
  }

  /** Loads the booked schedule from the core on first use. */
  private async ensureLoaded(m: EntityManager, accountNumber: string) {
    if (await m.count(SimServicingLine, { where: { accountNumber } })) return;
    const loan = await m.findOne(SimCoreLoan, { where: { accountNumber } });
    if (!loan) throw new NotFoundException(`Core has no loan ${accountNumber}`);
    await m.createQueryBuilder().insert().into(SimServicingLine).orIgnore()
      .values(loan.result.schedule.map((l) => ({ accountNumber, generation: 1, ...l }))).execute();
  }

  private async currentLines(m: EntityManager, accountNumber: string, generation: number) {
    return m.find(SimServicingLine, { where: { accountNumber, generation }, order: { seq: 'ASC' } });
  }

  private async read(m: EntityManager, accountNumber: string): Promise<ServicingSnapshot> {
    await this.ensureLoaded(m, accountNumber);
    const asOf = await this.readAsOf(m);
    const rows = await m.find(SimServicingLine, { where: { accountNumber }, order: { generation: 'ASC', seq: 'ASC' } });
    const generation = rows.reduce((g, r) => Math.max(g, r.generation), 1);
    return { accountNumber, asOf, generation, lines: rows.map((r) => toLine(r, asOf)) };
  }

  private async applyRestructure(req: RestructureRequest): Promise<RestructureResult> {
    const existing = await this.ds.getRepository(SimServicingRestructure).findOne({ where: { idempotencyKey: req.idempotencyKey } });
    if (existing) {
      if (existing.accountNumber !== req.accountNumber) throw new ConflictException('Core: this idempotency key belongs to a different loan');
      return existing.result;
    }
    try {
      return await this.ds.transaction(async (m) => {
        await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`servicing:${req.accountNumber}`]);
        const again = await m.findOne(SimServicingRestructure, { where: { idempotencyKey: req.idempotencyKey } });
        if (again) return again.result;
        const s = await this.read(m, req.accountNumber);
        const owed = s.lines.filter((l) => l.status !== 'CLOSED').reduce((a, l) => a + principalOwed(l), 0n);
        if (owed !== BigInt(req.principalCentavos)) {
          throw new ConflictException({ statusCode: 409, error: 'STALE_PROPOSAL', message: `Outstanding principal is now ${owed} centavos, not ${req.principalCentavos}. Reject this proposal and propose again.` });
        }
        const toClose = s.lines.filter((l) => l.status === 'MISSED' || l.status === 'UPCOMING');
        await m.update(SimServicingLine, { accountNumber: req.accountNumber, generation: s.generation, seq: In(toClose.map((l) => l.seq)) }, { closed: true });
        const generation = s.generation + 1;
        const sched = amortize(BigInt(req.principalCentavos), req.annualRateBps, req.tenorMonths);
        const newSchedule = sched.lines.map((l) => ({
          seq: l.seq, dueDate: addMonths(req.firstDueDate, l.seq - 1),
          principalCentavos: l.principal.toString(), interestCentavos: l.interest.toString(), totalCentavos: l.total.toString(),
        }));
        await m.insert(SimServicingLine, newSchedule.map((l) => ({ accountNumber: req.accountNumber, generation, ...l })));
        const result: RestructureResult = { accountNumber: req.accountNumber, generation, closedLines: toClose.map((l) => ({ ...l, status: 'CLOSED' as const })), newSchedule };
        await m.insert(SimServicingRestructure, { idempotencyKey: req.idempotencyKey, accountNumber: req.accountNumber, result });
        return result;
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      const winner = await this.ds.getRepository(SimServicingRestructure).findOneOrFail({ where: { idempotencyKey: req.idempotencyKey } });
      return winner.result;
    }
  }
}

/** Instalments not marked missed are settled by auto-debit on their due date. A line due on the as-of date is not yet late. */
function toLine(r: SimServicingLine, asOf: string): ServicingLine {
  const base = { generation: r.generation, seq: r.seq, dueDate: r.dueDate, principalCentavos: r.principalCentavos, interestCentavos: r.interestCentavos, totalCentavos: r.totalCentavos };
  const paid = BigInt(r.paidCentavos);
  if (paid >= BigInt(r.totalCentavos)) return { ...base, paidCentavos: r.totalCentavos, status: 'PAID' };
  if (r.closed) return { ...base, paidCentavos: r.paidCentavos, status: 'CLOSED' };
  if (r.dueDate >= asOf) return { ...base, paidCentavos: r.paidCentavos, status: 'UPCOMING' };
  if (r.missed) return { ...base, paidCentavos: r.paidCentavos, status: 'MISSED' };
  return { ...base, paidCentavos: r.totalCentavos, status: 'PAID' };
}
