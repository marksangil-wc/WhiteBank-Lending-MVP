import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { KycAmlPort, KycAmlResult } from '@whitebank/contracts';
import { Applicant } from '../entities';
import { SANCTIONED_PROFILES } from './fixtures';
import { SimulationControl } from './simulation-control.service';

@Injectable()
export class SimulatedKycAmlAdapter implements KycAmlPort {
  constructor(@InjectRepository(Applicant) private readonly applicants: Repository<Applicant>, private readonly sim: SimulationControl) {}
  async screen(applicantId: string): Promise<KycAmlResult> {
    await this.sim.guard('kycAml');
    const a = await this.applicants.findOneByOrFail({ id: applicantId });
    const hit = SANCTIONED_PROFILES.has(a.simProfile);
    return { sanctionsHit: hit, watchlist: hit ? ['SIM-OFAC-SDN'] : [], source: 'SIMULATED_AML' };
  }
}
