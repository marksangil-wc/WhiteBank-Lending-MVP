import { Controller, Get } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Applicant, LoanProduct } from '../entities';
import { RulesetsService } from '../rulesets/rulesets.service';

@Controller()
export class CatalogController {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly rulesets: RulesetsService) {}
  /** Products with the ruleset new applications will use (the product's own column is only the seed default). */
  @Get('products') async products() {
    const live = (await this.rulesets.live()).version;
    return (await this.ds.getRepository(LoanProduct).find()).map((p) => ({ ...p, rulesetVersion: live }));
  }
  /** Only loan officers capture applications; returns just what the picker shows (no date of birth or sim profile). */
  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Get('applicants')
  applicants() {
    return this.ds.getRepository(Applicant).find({ select: { id: true, fullName: true, employer: true, monthlyIncomeCentavos: true }, order: { fullName: 'ASC' } });
  }
}
