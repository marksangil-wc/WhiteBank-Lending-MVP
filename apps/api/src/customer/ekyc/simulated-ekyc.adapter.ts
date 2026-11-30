import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { Repository } from 'typeorm';
import { IdentityVerificationPort, IdentityVerificationResult, IdentityVerificationSession, IdentityVerificationStart } from '@whitebank/contracts';
import { Applicant } from '../../entities';
import { SimulationControl } from '../../simulators/simulation-control.service';

/** Simulated profiles whose identity check fails (synthetic data only). */
const FAILING_PROFILES = new Set(['sanctions-hit']);

/**
 * SIMULATED eKYC, used when no Tencent credentials are configured. There is no hosted page: the "verification URL"
 * is the redirect URL itself, so the borrower lands straight on the completion page. Passes unless the applicant's
 * simulated profile is set to fail. Outage/timeout come from the `ekyc` simulation switch.
 */
@Injectable()
export class SimulatedEkycAdapter implements IdentityVerificationPort {
  constructor(private readonly sim: SimulationControl, @InjectRepository(Applicant) private readonly applicants: Repository<Applicant>) {}

  async start(req: IdentityVerificationStart): Promise<IdentityVerificationSession> {
    await this.sim.guard('ekyc');
    // The token carries the applicant id so a result survives an API restart.
    const bizToken = `SIM-EKYC.${req.applicantId}.${randomBytes(6).toString('hex')}`;
    const url = new URL(req.redirectUrl);
    url.searchParams.set('token', bizToken);
    return { bizToken, verificationUrl: url.toString(), source: 'SIMULATED_EKYC' };
  }

  async result(bizToken: string): Promise<IdentityVerificationResult> {
    await this.sim.guard('ekyc');
    const applicantId = bizToken.split('.')[1] ?? '';
    const applicant = /^[0-9a-f-]{36}$/.test(applicantId) ? await this.applicants.findOne({ where: { id: applicantId } }) : null;
    const passed = !!applicant && !FAILING_PROFILES.has(applicant.simProfile);
    return {
      pending: false, passed, errorCode: passed ? 0 : 1001,
      errorMessage: passed ? 'Verified: same person as the ID document' : 'Face did not match the ID document',
      similarity: passed ? 92.5 : 41.0, documentPassed: !!applicant, attempts: 1, source: 'SIMULATED_EKYC',
    };
  }
}
