import { Controller, Get, Headers, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { BookingService } from './booking.service';

type Req = { user: AuthUser };

@Controller('applications/:id')
export class BookingController {
  constructor(private readonly svc: BookingService) {}

  @Roles('LOAN_OPERATIONS') @Post('booking/prepare')
  prepare(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.prepare(id, r.user); }

  @Roles('LOAN_OPERATIONS') @Post('booking/confirm')
  confirm(@Param('id', ParseUUIDPipe) id: string, @Headers('idempotency-key') key: string | undefined, @Req() r: Req) {
    return this.svc.confirm(id, key, r.user);
  }

  @Roles('LOAN_OPERATIONS') @Post('disburse')
  disburse(@Param('id', ParseUUIDPipe) id: string, @Headers('idempotency-key') key: string | undefined, @Req() r: Req) {
    return this.svc.disburse(id, key, r.user);
  }

  @Get('booking/checklist') checklist(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.checklist(id, r.user); }

  @Get('loan-account') loanAccount(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.loanAccount(id, r.user); }

  @Get('reconciliation') reconcile(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.reconcile(id, r.user); }
}
