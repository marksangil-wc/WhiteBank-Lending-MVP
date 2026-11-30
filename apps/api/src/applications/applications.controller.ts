import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { ApplicationsService } from './applications.service';
import { CreateApplicationDto } from './dto';

type Req = { user: AuthUser };
class WithdrawDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @IsNotEmpty({ message: 'a reason is required' }) @MaxLength(500) reason!: string;
}
class ConfirmIncomeDto { @Matches(/^[1-9]\d{0,14}$/, { message: 'monthlyIncomeCentavos must be a positive whole number of centavos' }) monthlyIncomeCentavos!: string }

@Controller('applications')
export class ApplicationsController {
  constructor(private readonly svc: ApplicationsService) {}

  @Get() list(@Req() r: Req) { return this.svc.list(r.user); }

  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Post()
  create(@Body() dto: CreateApplicationDto, @Req() r: Req) { return this.svc.create(dto, r.user); }

  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Post(':id/submit')
  submit(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.submit(id, r.user); }

  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Post(':id/consent')
  recordConsent(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.recordConsent(id, r.user); }

  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Post(':id/withdraw')
  withdraw(@Param('id', ParseUUIDPipe) id: string, @Body() dto: WithdrawDto, @Req() r: Req) { return this.svc.withdraw(id, dto.reason, r.user); }

  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Post(':id/documents/payslip')
  scanPayslip(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.scanPayslip(id, r.user); }

  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Post(':id/verified-income')
  confirmIncome(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmIncomeDto, @Req() r: Req) { return this.svc.confirmIncome(id, dto.monthlyIncomeCentavos, r.user); }

  @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.detail(id, r.user); }

  @Get(':id/decisions/:decisionId/reproduce')
  reproduce(@Param('id', ParseUUIDPipe) id: string, @Param('decisionId', ParseUUIDPipe) d: string, @Req() r: Req) {
    return this.svc.reproduce(id, d, r.user);
  }
}
