import { Controller, Get } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Applicant, LoanProduct } from '../entities';

@Controller()
export class CatalogController {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}
  @Get('products') products() { return this.ds.getRepository(LoanProduct).find(); }
  @Get('applicants') applicants() { return this.ds.getRepository(Applicant).find({ order: { fullName: 'ASC' } }); }
}
