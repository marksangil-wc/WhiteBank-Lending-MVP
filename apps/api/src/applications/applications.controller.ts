import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { ApplicationsService } from './applications.service';
import { CreateApplicationDto } from './dto';

type Req = { user: AuthUser };

@Controller('applications')
export class ApplicationsController {
  constructor(private readonly svc: ApplicationsService) {}

  @Get() list(@Req() r: Req) { return this.svc.list(r.user); }

  @Roles('LOAN_OFFICER') @Post()
  create(@Body() dto: CreateApplicationDto, @Req() r: Req) { return this.svc.create(dto, r.user); }

  @Roles('LOAN_OFFICER') @Post(':id/submit')
  submit(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.submit(id, r.user); }

  @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.detail(id, r.user); }

  @Get(':id/decisions/:decisionId/reproduce')
  reproduce(@Param('id', ParseUUIDPipe) id: string, @Param('decisionId', ParseUUIDPipe) d: string, @Req() r: Req) {
    return this.svc.reproduce(id, d, r.user);
  }
}
