import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { DataSource, In } from 'typeorm';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { Application, ComplianceEscalation, User } from '../entities';
import { WorkflowService } from '../workflow/workflow.service';

class ReviewDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @IsNotEmpty({ message: 'a review note is required' }) @MaxLength(1000) note!: string;
}
type Req = { user: AuthUser };

/** PRD F6: Compliance reviews AML escalations. Reviewing records the outcome; it never changes the loan decision. */
@Roles('COMPLIANCE')
@Controller('compliance/escalations')
export class ComplianceController {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly workflow: WorkflowService) {}

  @Get()
  async list() {
    const rows = await this.ds.getRepository(ComplianceEscalation).find({ order: { createdAt: 'DESC' } });
    const apps = rows.length ? await this.ds.getRepository(Application).find({ where: { id: In(rows.map((r) => r.applicationId)) } }) : [];
    const byId = new Map(apps.map((a) => [a.id, a]));
    return rows.map((r) => ({ ...r, reference: byId.get(r.applicationId)?.reference, applicant: byId.get(r.applicationId)?.applicant.fullName }));
  }

  @Post(':escalationId/review')
  async review(@Param('escalationId', ParseUUIDPipe) escalationId: string, @Body() dto: ReviewDto, @Req() r: Req) {
    return this.ds.transaction(async (m) => {
      // No eager joins under FOR UPDATE (Postgres refuses to lock the nullable side of an outer join).
      const e = await m.findOne(ComplianceEscalation, { where: { id: escalationId }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
      if (!e) throw new NotFoundException('Escalation not found');
      if (e.status === 'REVIEWED') throw new ConflictException('This escalation was already reviewed');
      Object.assign(e, { status: 'REVIEWED', reviewNote: dto.note, reviewedBy: { id: r.user.id } as User, reviewedAt: new Date() });
      await m.save(ComplianceEscalation, e);
      await this.workflow.log(m, e.applicationId, r.user, 'COMPLIANCE_REVIEWED', null, null, { escalationId: e.id, note: dto.note });
      return e;
    });
  }
}
