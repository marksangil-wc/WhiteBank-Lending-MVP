import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CoreBankingPort, CoreBookingRequest, CoreBookingResult, ProviderUnavailableError } from '@whitebank/contracts';
import { isUniqueViolation } from '../db/errors';
import { SimCoreLoan } from '../entities';
import { amortize } from '../money/amortization';
import { addMonths } from '../money/dates';
import { SimulationControl } from './simulation-control.service';

/**
 * SIMULATED core banking. Owns the loan account and the schedule calculation (PRD P2).
 * Idempotent by key: the same key always returns the same account.
 * Modes: outage → nothing booked; timeout → booked in the core, but the response is "lost",
 * which is the case a safe retry must handle.
 */
@Injectable()
export class SimulatedCoreBankingAdapter implements CoreBankingPort {
  constructor(@InjectRepository(SimCoreLoan) private readonly loans: Repository<SimCoreLoan>, private readonly sim: SimulationControl) {}

  async bookLoan(req: CoreBookingRequest): Promise<CoreBookingResult> {
    const mode = this.sim.get('core');
    if (mode === 'outage') throw new ProviderUnavailableError('core', 'outage');

    const existing = await this.loans.findOne({ where: { idempotencyKey: req.idempotencyKey } });
    let result: CoreBookingResult;
    if (existing) {
      if (existing.applicationId !== req.applicationId) throw new ConflictException('Core: this idempotency key belongs to a different application');
      result = existing.result;
    } else {
      const other = await this.loans.findOne({ where: { applicationId: req.applicationId } });
      if (other) throw new ConflictException('Core already holds a loan for this application under a different key');
      const s = amortize(BigInt(req.principalCentavos), req.annualRateBps, req.tenorMonths);
      result = {
        accountNumber: `SIM-LN-${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 90 + 10)}`,
        schedule: s.lines.map((l) => ({
          seq: l.seq, dueDate: addMonths(req.firstDueDate, l.seq - 1),
          principalCentavos: l.principal.toString(), interestCentavos: l.interest.toString(), totalCentavos: l.total.toString(),
        })),
        source: 'SIMULATED_CORE',
      };
      try {
        // insert (not save) so a duplicate fails instead of updating
        await this.loans.insert(this.loans.create({ idempotencyKey: req.idempotencyKey, applicationId: req.applicationId, accountNumber: result.accountNumber, result }));
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        // Lost a race with a concurrent request: same key → return its loan; different key → refuse.
        const winner = await this.loans.findOne({ where: { idempotencyKey: req.idempotencyKey } });
        if (!winner || winner.applicationId !== req.applicationId) throw new ConflictException('Core already holds a loan for this application under a different key');
        result = winner.result;
      }
    }
    if (mode === 'timeout') throw new ProviderUnavailableError('core', 'timeout');
    return result;
  }
}
