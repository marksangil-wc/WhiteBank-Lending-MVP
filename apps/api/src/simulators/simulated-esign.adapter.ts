import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ESignaturePort, ESignatureRequest, ESignatureResult, ProviderUnavailableError } from '@whitebank/contracts';
import { isUniqueViolation } from '../db/errors';
import { SimESignEnvelope } from '../entities';
import { SimulationControl } from './simulation-control.service';

/**
 * SIMULATED e-signature provider: the borrower "signs" immediately. Idempotent by key.
 * outage → nothing signed; timeout → signed, but the response is lost (a retry returns the same envelope).
 */
@Injectable()
export class SimulatedESignatureAdapter implements ESignaturePort {
  constructor(@InjectRepository(SimESignEnvelope) private readonly rows: Repository<SimESignEnvelope>, private readonly sim: SimulationControl) {}

  async requestSignature(req: ESignatureRequest): Promise<ESignatureResult> {
    const mode = this.sim.get('esign');
    if (mode === 'outage') throw new ProviderUnavailableError('esign', 'outage');
    let row = await this.rows.findOne({ where: { idempotencyKey: req.idempotencyKey } });
    if (row && (row.applicationId !== req.applicationId || row.documentHash !== req.documentHash)) {
      throw new ConflictException('E-signature: this key was used for a different document');
    }
    if (!row) {
      row = this.rows.create({ idempotencyKey: req.idempotencyKey, applicationId: req.applicationId, documentHash: req.documentHash, envelopeId: `SIM-ENV-${Date.now().toString().slice(-9)}`, signedAt: new Date() });
      try {
        await this.rows.insert(row);
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        const winner = await this.rows.findOne({ where: { idempotencyKey: req.idempotencyKey } });
        if (!winner || winner.documentHash !== req.documentHash) throw new ConflictException('E-signature: already signed for a different document');
        row = winner;
      }
    }
    if (mode === 'timeout') throw new ProviderUnavailableError('esign', 'timeout');
    return { envelopeId: row.envelopeId, signedAt: row.signedAt.toISOString(), documentHash: row.documentHash, source: 'SIMULATED_ESIGN' };
  }
}
