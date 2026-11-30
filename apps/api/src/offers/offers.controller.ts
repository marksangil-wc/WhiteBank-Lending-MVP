import { Controller, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { OffersService } from './offers.service';

type Req = { user: AuthUser };

@Controller('applications/:id/offer')
export class OffersController {
  constructor(private readonly svc: OffersService) {}
  @Get() get(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.get(id, r.user); }
  @Roles('LOAN_OFFICER') @Post('accept') accept(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.accept(id, r.user); }
}
