import { Controller, Get } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Applicant, LoanProduct } from '../entities';

@Controller()
export class CatalogController {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}
  @Get('products') products() { return this.ds.getRepository(LoanProduct).find(); }
  /** Only loan officers capture applications; returns just what the picker shows (no date of birth or sim profile). */
  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Get('applicants')
  applicants() {
    return this.ds.getRepository(Applicant).find({ select: { id: true, fullName: true, employer: true, monthlyIncomeCentavos: true }, order: { fullName: 'ASC' } });
  }
}
