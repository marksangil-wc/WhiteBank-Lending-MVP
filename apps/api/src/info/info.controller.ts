import { Body, Controller, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { IsInt, Max, Min } from 'class-validator';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { InfoService } from './info.service';

class RequestInfoDto { @IsInt() @Min(1) @Max(12) months!: number }
type Req = { user: AuthUser };

@Controller('applications/:id/information')
export class InfoController {
  constructor(private readonly svc: InfoService) {}
  @Roles('LOAN_OFFICER') @Post('request') request(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RequestInfoDto, @Req() r: Req) { return this.svc.request(id, dto.months, r.user); }
  @Roles('LOAN_OFFICER') @Post('receive') receive(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.receive(id, r.user); }
}
