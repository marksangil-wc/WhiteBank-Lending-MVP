import { ConflictException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ProviderUnavailableError, STATEMENTS_PORT, StatementAnalysisPort } from '@whitebank/contracts';
import { AuthUser } from '../auth/auth.guard';
import { ApplicationsService } from '../applications/applications.service';
import { Application, InformationRequest, User } from '../entities';
import { WorkflowService } from '../workflow/workflow.service';

/** PRD F2 steps 3–5: request bank statements, record the upload, analyse them, then return to review. */
@Injectable()
export class InfoService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly workflow: WorkflowService,
    private readonly apps: ApplicationsService,
    @Inject(STATEMENTS_PORT) private readonly statements: StatementAnalysisPort,
  ) {}

  async request(id: string, months: number, user: AuthUser) {
    await this.apps.getVisible(id, user);
    return this.ds.transaction(async (m) => {
      const app = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
      if (!app || app.status !== 'REFERRED') throw new ConflictException(`Case is ${app?.status}; information can only be requested on a referred case`);
      const req = await m.save(InformationRequest, m.create(InformationRequest, {
        applicationId: id, item: `Bank statements (${months} months)`, months, status: 'OPEN', analysis: null, receivedAt: null, requestedBy: { id: user.id } as User,
      }));
      await this.workflow.transition(m, app, 'INFO_REQUESTED', user, 'INFORMATION_REQUESTED', { requestId: req.id, item: req.item });
      return { application: app, request: req };
    });
  }

  /** Records that the borrower uploaded the statements (simulated) and runs the simulated statement analysis. */
  async receive(id: string, user: AuthUser) {
    const pre = await this.apps.getVisible(id, user);
    if (pre.status !== 'INFO_REQUESTED') throw new ConflictException(`Case is ${pre.status}; there is no open information request`);
    const open = await this.ds.getRepository(InformationRequest).findOneOrFail({ where: { applicationId: id, status: 'OPEN' } });
    let analysis;
    try {
      analysis = await this.statements.analyse(pre.applicant.id, open.months);
    } catch (e) {
      if (!(e instanceof ProviderUnavailableError)) throw e;
      await this.ds.transaction((m) => this.workflow.log(m, id, user, 'STATEMENT_ANALYSIS_FAILED', 'INFO_REQUESTED', 'INFO_REQUESTED', { provider: 'statements', mode: e.mode }));
      throw new ServiceUnavailableException({ statusCode: 503, error: 'STATEMENTS_UNAVAILABLE', message: 'Statement analysis did not respond. The request stays open; try again.' });
    }
    return this.ds.transaction(async (m) => {
      const app = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
      if (!app || app.status !== 'INFO_REQUESTED') throw new ConflictException(`Case is ${app?.status}`);
      Object.assign(open, { status: 'RECEIVED', analysis, receivedAt: new Date() });
      await m.save(InformationRequest, open);
      await this.workflow.transition(m, app, 'REFERRED', user, 'INFORMATION_RECEIVED', {
        requestId: open.id, verifiedMonthlyIncomeCentavos: analysis.verifiedMonthlyIncomeCentavos, matchesDeclared: analysis.matchesDeclared, source: analysis.source,
      });
      return { application: app, request: open };
    });
  }
}
