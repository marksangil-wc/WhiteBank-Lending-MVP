import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BureauPort, BureauReport } from '@whitebank/contracts';
import { Applicant } from '../entities';
import { BUREAU_FIXTURES } from './fixtures';
import { SimulationControl } from './simulation-control.service';

@Injectable()
export class SimulatedBureauAdapter implements BureauPort {
  constructor(@InjectRepository(Applicant) private readonly applicants: Repository<Applicant>, private readonly sim: SimulationControl) {}
  async pull(applicantId: string): Promise<BureauReport> {
    await this.sim.guard('bureau');
    const a = await this.applicants.findOneByOrFail({ id: applicantId });
    const f = BUREAU_FIXTURES[a.simProfile] ?? BUREAU_FIXTURES['thin-file'];
    return {
      bureauScore: f.bureauScore, tradelines: f.tradelines, existingDefault: f.existingDefault,
      monthlyDebtCentavos: String(f.monthlyDebtPesos * 100), pulledAt: new Date().toISOString(), source: 'SIMULATED_BUREAU',
    };
  }
}
