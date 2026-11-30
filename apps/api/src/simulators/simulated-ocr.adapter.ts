import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PayslipExtraction, PayslipOcrPort } from '@whitebank/contracts';
import { Applicant } from '../entities';
import { PAYSLIP_FIXTURES } from './fixtures';
import { SimulationControl } from './simulation-control.service';

/** SIMULATED payslip OCR (stands in for Document AI / Textract). Deterministic per applicant; synthetic data only. */
@Injectable()
export class SimulatedPayslipOcrAdapter implements PayslipOcrPort {
  constructor(@InjectRepository(Applicant) private readonly applicants: Repository<Applicant>, private readonly sim: SimulationControl) {}

  async extract(applicantId: string): Promise<PayslipExtraction> {
    await this.sim.guard('ocr');
    const a = await this.applicants.findOneByOrFail({ id: applicantId });
    const f = PAYSLIP_FIXTURES[a.simProfile];
    return {
      monthlyIncomeCentavos: f ? String(f.monthlyIncomePesos * 100) : a.monthlyIncomeCentavos,
      employer: a.employer, confidence: f?.confidence ?? 97, source: 'SIMULATED_OCR',
    };
  }
}
