import { Body, Controller, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { ApproveDto, EscalateDto, RecommendDto } from './dto';
import { ReviewService } from './review.service';

type Req = { user: AuthUser };

@Controller('applications/:id')
export class ReviewController {
  constructor(private readonly svc: ReviewService) {}

  @Roles('LOAN_OFFICER') @Post('recommend')
  recommend(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RecommendDto, @Req() r: Req) { return this.svc.recommend(id, dto, r.user); }

  @Roles('APPROVER') @Post('decide')
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApproveDto, @Req() r: Req) { return this.svc.decide(id, dto, r.user); }

  @Roles('APPROVER') @Post('escalate')
  escalate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EscalateDto, @Req() r: Req) { return this.svc.escalate(id, dto, r.user); }
}
