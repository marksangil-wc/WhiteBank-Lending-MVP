import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DisbursementPort, DisbursementRequest, DisbursementResult, ProviderUnavailableError } from '@whitebank/contracts';
import { isUniqueViolation } from '../db/errors';
import { SimDisbursement } from '../entities';
import { SimulationControl } from './simulation-control.service';

/** SIMULATED payment rail. Idempotent by key; one payout per loan account. Timeout = sent but response lost. */
@Injectable()
export class SimulatedDisbursementAdapter implements DisbursementPort {
  constructor(@InjectRepository(SimDisbursement) private readonly rows: Repository<SimDisbursement>, private readonly sim: SimulationControl) {}

  async disburse(req: DisbursementRequest): Promise<DisbursementResult> {
    const mode = this.sim.get('disbursement');
    if (mode === 'outage') throw new ProviderUnavailableError('disbursement', 'outage');
    let row = await this.rows.findOne({ where: { idempotencyKey: req.idempotencyKey } });
    if (row && row.accountNumber !== req.accountNumber) throw new ConflictException('Payments: this idempotency key belongs to a different loan account');
    if (!row) {
      if (await this.rows.findOne({ where: { accountNumber: req.accountNumber } })) {
        throw new ConflictException('This loan account was already paid out under a different key');
      }
      row = this.rows.create({ idempotencyKey: req.idempotencyKey, accountNumber: req.accountNumber, amountCentavos: req.amountCentavos, reference: `SIM-PAY-${Date.now().toString().slice(-9)}` });
      try {
        await this.rows.insert(row);
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        const winner = await this.rows.findOne({ where: { idempotencyKey: req.idempotencyKey } });
        if (!winner || winner.accountNumber !== req.accountNumber) throw new ConflictException('This loan account was already paid out under a different key');
        row = winner;
      }
    }
    if (mode === 'timeout') throw new ProviderUnavailableError('disbursement', 'timeout');
    return { reference: row.reference, status: 'SENT', source: 'SIMULATED_DISBURSEMENT' };
  }
}
