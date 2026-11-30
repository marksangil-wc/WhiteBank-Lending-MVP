import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { AppraisalPort, AppraisalRequest, AppraisalResult } from '@whitebank/contracts';
import { SimulationControl } from '../simulators/simulation-control.service';

/** SIMULATED appraised values per title number, in pesos. Synthetic only. */
export const APPRAISAL_FIXTURES: Record<string, number> = {
  'CCT-SIM-0451': 5_600_000, // Carlo Mendoza's condo unit (PRD F5)
};
const DEFAULT_APPRAISAL_PESOS = 3_000_000;

/** SIMULATED property appraiser (stands in for an accredited appraisal firm). Deterministic per title. */
@Injectable()
export class SimulatedAppraisalAdapter implements AppraisalPort {
  constructor(private readonly sim: SimulationControl) {}

  async appraise(req: AppraisalRequest): Promise<AppraisalResult> {
    await this.sim.guard('appraisal');
    const pesos = APPRAISAL_FIXTURES[req.titleNumber] ?? DEFAULT_APPRAISAL_PESOS;
    const ref = createHash('sha256').update(`${req.applicationId}:${req.titleNumber}`).digest('hex').slice(0, 10).toUpperCase();
    return { appraisedValueCentavos: String(pesos * 100), appraisedAt: new Date().toISOString(), reference: `SIM-APR-${ref}`, source: 'SIMULATED_APPRAISAL' };
  }
}
