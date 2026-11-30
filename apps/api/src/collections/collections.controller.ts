import { Body, Controller, Get, Headers, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { isDemoMode } from '../config';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { Application, LoanAccount } from '../entities';
import { CollectionCase } from '../entities/modules/collections';
import { WorkflowService } from '../workflow/workflow.service';
import { CollectionsService } from './collections.service';
import { ActionDto, AsOfDto, DecisionNoteDto, DemoMissedDto, DemoPaymentDto, ProposeRestructureDto, RecommendWriteOffDto, RecoveryDto } from './dto';
import { SimulatedServicingAdapter } from './simulated-servicing.adapter';

type Req = { user: AuthUser };
/** Who may see collection cases. Branch officers and credit risk have no collections role. */
const READERS = ['COLLECTOR', 'LOAN_OFFICER', 'APPROVER', 'LOAN_OPERATIONS', 'COMPLIANCE'] as const;

@Controller('collections')
export class CollectionsController {
  constructor(private readonly svc: CollectionsService) {}

  @Roles('LOAN_OPERATIONS', 'COLLECTOR') @Post('run-delinquency')
  runDelinquency(@Req() r: Req) { return this.svc.runDelinquency(r.user); }

  @Roles('LOAN_OPERATIONS', 'COLLECTOR') @Post('run-reminders')
  runReminders(@Req() r: Req) { return this.svc.runReminders(r.user); }

  @Roles(...READERS) @Get('cases')
  list(@Query('status') status?: string, @Query('limit') limit?: string, @Query('offset') offset?: string) {
    return this.svc.listCases(status, limit ? Number.parseInt(limit, 10) || 100 : 100, offset ? Number.parseInt(offset, 10) || 0 : 0);
  }

  @Roles(...READERS) @Get('cases/:id')
  get(@Param('id', ParseUUIDPipe) id: string) { return this.svc.getCase(id); }

  @Roles('COLLECTOR') @Post('cases/:id/actions')
  action(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ActionDto, @Req() r: Req) { return this.svc.addAction(id, dto, r.user); }

  @Roles('COLLECTOR', 'LOAN_OFFICER') @Post('cases/:id/restructure')
  propose(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ProposeRestructureDto, @Req() r: Req) { return this.svc.proposeRestructure(id, dto, r.user); }

  @Roles('APPROVER') @Post('cases/:id/restructure/:pid/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @Param('pid', ParseUUIDPipe) pid: string, @Headers('idempotency-key') key: string | undefined, @Req() r: Req) {
    return this.svc.approveRestructure(id, pid, key, r.user);
  }

  @Roles('APPROVER') @Post('cases/:id/restructure/:pid/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Param('pid', ParseUUIDPipe) pid: string, @Body() dto: DecisionNoteDto, @Req() r: Req) {
    return this.svc.rejectRestructure(id, pid, dto.note, r.user);
  }

  @Roles('COLLECTOR') @Post('cases/:id/write-off')
  recommend(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RecommendWriteOffDto, @Req() r: Req) { return this.svc.recommendWriteOff(id, dto.reason, r.user); }

  @Roles('APPROVER') @Post('cases/:id/write-off/approve')
  approveWriteOff(@Param('id', ParseUUIDPipe) id: string, @Req() r: Req) { return this.svc.decideWriteOff(id, 'APPROVE', undefined, r.user); }

  @Roles('APPROVER') @Post('cases/:id/write-off/reject')
  rejectWriteOff(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionNoteDto, @Req() r: Req) { return this.svc.decideWriteOff(id, 'REJECT', dto.note, r.user); }

  @Roles('COLLECTOR', 'LOAN_OPERATIONS') @Post('cases/:id/write-off/recoveries')
  recovery(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RecoveryDto, @Headers('idempotency-key') key: string | undefined, @Req() r: Req) {
    return this.svc.recordRecovery(id, dto, key, r.user);
  }
}

/** Demo-only controls for the simulated servicing feed. Loan operations only; gone when DEMO_MODE=false. */
@Controller('collections/demo')
export class CollectionsDemoController {
  constructor(
    private readonly servicing: SimulatedServicingAdapter,
    private readonly workflow: WorkflowService,
    @InjectDataSource() private readonly ds: DataSource,
  ) {}

  @Roles('LOAN_OPERATIONS') @Get('loans')
  async loans() {
    assertDemo();
    const accounts = await this.ds.getRepository(LoanAccount).createQueryBuilder('la')
      .innerJoin(Application, 'a', 'a.id = la."applicationId"').where('a.status IN (:...s)', { s: ['BOOKED', 'DISBURSED'] })
      .orderBy('la.createdAt', 'DESC').limit(200).getMany(); // limit, not take: take() + this join breaks TypeORM's paging query
    const apps = await this.ds.getRepository(Application).findBy({ id: In(accounts.map((a) => a.applicationId)) });
    return {
      asOf: await this.servicing.asOf(),
      loans: accounts.map((a) => ({ accountNumber: a.accountNumber, applicationId: a.applicationId, borrowerName: apps.find((x) => x.id === a.applicationId)?.applicant.fullName ?? '—', principalCentavos: a.principalCentavos, tenorMonths: a.tenorMonths })),
    };
  }

  @Roles('LOAN_OPERATIONS') @Get('loans/:accountNumber')
  loan(@Param('accountNumber') n: string) { assertDemo(); return this.servicing.snapshot(n); }

  @Roles('LOAN_OPERATIONS') @Put('as-of')
  setAsOf(@Body() dto: AsOfDto) { assertDemo(); return this.servicing.setAsOf(dto.asOf).then((asOf) => ({ asOf })); }

  @Roles('LOAN_OPERATIONS') @Post('loans/:accountNumber/missed')
  async missed(@Param('accountNumber') n: string, @Body() dto: DemoMissedDto, @Req() r: Req) {
    assertDemo();
    const snap = await this.servicing.markMissed(n, dto.seqs);
    await this.logDemo(n, r.user, 'COLLECTION_DEMO_MARKED_MISSED', { seqs: dto.seqs });
    return snap;
  }

  @Roles('LOAN_OPERATIONS') @Post('loans/:accountNumber/payments')
  async payment(@Param('accountNumber') n: string, @Body() dto: DemoPaymentDto, @Req() r: Req) {
    assertDemo();
    const snap = await this.servicing.recordPayment(n, BigInt(dto.amountCentavos));
    await this.logDemo(n, r.user, 'COLLECTION_DEMO_PAYMENT', { amountCentavos: dto.amountCentavos });
    return snap;
  }

  private async logDemo(accountNumber: string, user: AuthUser, action: string, payload: Record<string, unknown>) {
    const account = await this.ds.getRepository(LoanAccount).findOneOrFail({ where: { accountNumber } });
    const c = await this.ds.getRepository(CollectionCase).findOne({ where: { loanAccountId: account.id } });
    await this.ds.transaction((m) => this.workflow.log(m, account.applicationId, user, action, null, null, { caseId: c?.id ?? null, accountNumber, ...payload }));
  }
}

function assertDemo() {
  if (!isDemoMode()) throw new NotFoundException();
}
