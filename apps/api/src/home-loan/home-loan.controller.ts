import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { CollateralService } from './collateral.service';
import { CommitteeService } from './committee.service';
import { CommitteeVoteDto, RegisterCollateralDto, RegistryReferenceDto } from './dto';

type Req = { user: AuthUser };

/** PRD F5: collateral, appraisal, lien and insurance, and the credit committee. */
@Controller('applications/:id')
export class HomeLoanController {
  constructor(private readonly collateral: CollateralService, private readonly committee: CommitteeService) {}

  @Get('collateral') getCollateral(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.collateral.get(id, r.user); }

  @Roles('LOAN_OFFICER') @Post('collateral')
  register(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RegisterCollateralDto, @Req() r: Req) { return this.collateral.register(id, dto, r.user); }

  @Roles('LOAN_OFFICER') @Post('collateral/appraisal')
  appraise(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.collateral.appraise(id, r.user); }

  @Roles('LOAN_OPERATIONS') @Post('collateral/lien')
  lien(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RegistryReferenceDto, @Req() r: Req) { return this.collateral.registerLien(id, dto.reference, r.user); }

  @Roles('LOAN_OPERATIONS') @Post('collateral/insurance')
  insurance(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RegistryReferenceDto, @Req() r: Req) { return this.collateral.recordInsurance(id, dto.reference, r.user); }

  @Get('committee') getCommittee(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.committee.get(id, r.user); }

  @Roles('APPROVER') @Post('committee/refer')
  refer(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.committee.refer(id, r.user); }

  @Roles('APPROVER') @Post('committee/vote')
  vote(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CommitteeVoteDto, @Req() r: Req) { return this.committee.vote(id, dto, r.user); }
}
