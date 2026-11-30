import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { RulesetsService } from './rulesets.service';

class DraftDto {
  @IsInt() ageMin!: number; @IsInt() ageMax!: number; @IsInt() dtiCapBps!: number; @IsInt() thinFileTradelines!: number;
  @IsInt() approveFrom!: number; @IsInt() referFrom!: number; @IsInt() incomeMismatchBps!: number;
  @IsOptional() @IsInt() ltvCapBps?: number;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}
class ApproveDto { @IsIn(['SHADOW', 'LIVE']) mode!: 'SHADOW' | 'LIVE' }
class KillSwitchDto { @IsBoolean() paused!: boolean }
type Req = { user: AuthUser };

/** PRD F8: credit risk changes policy thresholds through draft → test → second-user approval → shadow → live. */
@Roles('CREDIT_RISK')
@Controller()
export class RulesetsController {
  constructor(private readonly svc: RulesetsService) {}
  @Get('rulesets') list() { return this.svc.list(); }
  @Get('rulesets/in-flight') inFlight() { return this.svc.inFlight(); }
  @Get('config-events') events() { return this.svc.events(); }
  @Post('rulesets') create(@Body() dto: DraftDto, @Req() r: Req) { const { notes, ...p } = dto; return this.svc.create(p, notes ?? '', r.user); }
  @Post('rulesets/:id/test') test(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.test(id, r.user); }
  @Post('rulesets/:id/submit') submit(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.submit(id, r.user); }
  @Post('rulesets/:id/approve') approve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApproveDto, @Req() r: Req) { return this.svc.approve(id, dto.mode, r.user); }
  @Post('rulesets/:id/reject') reject(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.reject(id, r.user); }
  @Get('rulesets/:id/shadow-report') shadowReport(@Param('id', ParseUUIDPipe) id: string) { return this.svc.shadowReport(id); }
  @Post('products/:id/kill-switch') killSwitch(@Param('id', ParseUUIDPipe) id: string, @Body() dto: KillSwitchDto, @Req() r: Req) { return this.svc.setKillSwitch(id, dto.paused, r.user); }
}
