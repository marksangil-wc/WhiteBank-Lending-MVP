import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Decimal from 'decimal.js';
import { Repository } from 'typeorm';
import { StatementAnalysis, StatementAnalysisPort } from '@whitebank/contracts';
import { Applicant } from '../entities';
import { STATEMENT_FIXTURES } from './fixtures';
import { SimulationControl } from './simulation-control.service';

/** SIMULATED bank-statement analysis (stands in for Perfios/Ocrolus-type providers). Deterministic per applicant. */
@Injectable()
export class SimulatedStatementAnalysisAdapter implements StatementAnalysisPort {
  constructor(@InjectRepository(Applicant) private readonly applicants: Repository<Applicant>, private readonly sim: SimulationControl) {}

  async analyse(applicantId: string, months: number): Promise<StatementAnalysis> {
    await this.sim.guard('statements');
    const a = await this.applicants.findOneByOrFail({ id: applicantId });
    const f = STATEMENT_FIXTURES[a.simProfile] ?? STATEMENT_FIXTURES['thin-file'];
    const verified = BigInt(f.verifiedMonthlyIncomePesos * 100);
    const declared = new Decimal(a.monthlyIncomeCentavos);
    const diff = new Decimal(verified.toString()).minus(declared).abs();
    return {
      months, averageMonthlyCreditsCentavos: String(f.averageMonthlyCreditsPesos * 100), verifiedMonthlyIncomeCentavos: verified.toString(),
      matchesDeclared: declared.isZero() ? false : diff.div(declared).lte('0.10'), source: 'SIMULATED_STATEMENTS',
    };
  }
}
