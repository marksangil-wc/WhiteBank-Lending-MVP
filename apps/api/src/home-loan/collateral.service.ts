import { ConflictException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { APPRAISAL_PORT, AppraisalPort, ProviderUnavailableError } from '@whitebank/contracts';
import { Application, User } from '../entities';
import { Collateral } from '../entities/modules/home-loan';
import { AuthUser } from '../auth/auth.guard';
import { isUniqueViolation } from '../db/errors';
import { ApplicationsService } from '../applications/applications.service';
import { WorkflowService } from '../workflow/workflow.service';
import { RegisterCollateralDto } from './dto';
import { ltvBps } from './secured';

/** Statuses in which the loan officer may register collateral or order an appraisal. */
const CAPTURE_STATUSES = ['DRAFT', 'REFERRED'];

@Injectable()
export class CollateralService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly workflow: WorkflowService,
    private readonly apps: ApplicationsService,
    @Inject(APPRAISAL_PORT) private readonly appraiser: AppraisalPort,
  ) {}

  async get(id: string, user: AuthUser) {
    const app = await this.apps.getVisible(id, user);
    const collateral = await this.ds.getRepository(Collateral).findOne({ where: { applicationId: id } });
    return { secured: app.product.secured, collateral, ltvBps: collateral ? ltvBps(app.amountCentavos, collateral.appraisedValueCentavos) : null };
  }

  async register(id: string, dto: RegisterCollateralDto, user: AuthUser) {
    const pre = await this.apps.getVisible(id, user);
    if (!pre.product.secured) throw new ConflictException(`${pre.product.name} is not a secured product; it takes no collateral`);
    try {
      return await this.ds.transaction(async (m) => {
        const app = await this.lockIn(m, id, CAPTURE_STATUSES, 'collateral is registered');
        if (await m.exists(Collateral, { where: { applicationId: id } })) throw alreadyRegistered();
        const c = await m.save(Collateral, m.create(Collateral, { applicationId: id, ...dto, registeredBy: { id: user.id } as User }));
        await this.workflow.log(m, id, user, 'COLLATERAL_REGISTERED', app.status, app.status, { type: c.type, titleNumber: c.titleNumber, developerAccount: c.developerAccount });
        return c;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw alreadyRegistered();
      throw e;
    }
  }

  /** Orders an appraisal from the simulated appraiser. The provider call runs outside the transaction. */
  async appraise(id: string, user: AuthUser) {
    const app = await this.apps.getVisible(id, user);
    if (!CAPTURE_STATUSES.includes(app.status)) throw new ConflictException(`Case is ${app.status}; appraisals are ordered on drafts or referred cases`);
    const c = await this.ds.getRepository(Collateral).findOne({ where: { applicationId: id } });
    if (!c) throw new ConflictException('Register the collateral before ordering an appraisal');
    let result;
    try {
      result = await this.appraiser.appraise({ applicationId: id, titleNumber: c.titleNumber, address: c.address });
    } catch (e) {
      if (!(e instanceof ProviderUnavailableError)) throw e;
      await this.ds.transaction((m) => this.workflow.log(m, id, user, 'APPRAISAL_FAILED', app.status, app.status, { provider: 'appraisal', mode: e.mode }));
      throw new ServiceUnavailableException({ statusCode: 503, error: 'APPRAISAL_UNAVAILABLE', message: 'The appraisal provider did not respond. Nothing was recorded; order the appraisal again.' });
    }
    return this.ds.transaction(async (m) => {
      const locked = await this.lockIn(m, id, CAPTURE_STATUSES, 'appraisals are recorded');
      const row = await m.findOneOrFail(Collateral, { where: { applicationId: id } });
      Object.assign(row, { appraisedValueCentavos: result.appraisedValueCentavos, appraisedAt: new Date(result.appraisedAt), appraisalReference: result.reference });
      await m.save(Collateral, row);
      await this.workflow.log(m, id, user, 'APPRAISAL_RECEIVED', locked.status, locked.status, {
        appraisedValueCentavos: result.appraisedValueCentavos, reference: result.reference, source: result.source,
        ltvBps: ltvBps(locked.amountCentavos, result.appraisedValueCentavos),
      });
      return row;
    });
  }

  /** Loan operations records the simulated land-registry lien annotation before booking. */
  registerLien(id: string, reference: string, user: AuthUser) {
    return this.setRegistryFlag(id, user, 'LIEN_REGISTERED', (c) => Object.assign(c, { lienRegistered: true, lienReference: reference }), { reference });
  }

  /** Loan operations records the property insurance policy (bank as loss payee) before booking. */
  recordInsurance(id: string, policy: string, user: AuthUser) {
    return this.setRegistryFlag(id, user, 'INSURANCE_RECORDED', (c) => Object.assign(c, { insured: true, insurancePolicy: policy }), { policy });
  }

  private async setRegistryFlag(id: string, user: AuthUser, action: string, apply: (c: Collateral) => void, payload: Record<string, unknown>) {
    await this.apps.getVisible(id, user);
    return this.ds.transaction(async (m) => {
      const app = await this.lockIn(m, id, ['OFFER_ACCEPTED'], 'lien and insurance are recorded before booking');
      const c = await m.findOne(Collateral, { where: { applicationId: id } });
      if (!c) throw new NotFoundException('This case has no collateral');
      apply(c);
      await m.save(Collateral, c);
      await this.workflow.log(m, id, user, action, app.status, app.status, payload);
      return c;
    });
  }

  private async lockIn(m: EntityManager, id: string, statuses: string[], what: string) {
    const app = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
    if (!app) throw new NotFoundException('Case not found');
    if (!statuses.includes(app.status)) throw new ConflictException(`Case is ${app.status}; ${what} on ${statuses.join(' or ')} cases`);
    return app;
  }
}

function alreadyRegistered() {
  return new ConflictException({ statusCode: 409, error: 'COLLATERAL_EXISTS', message: 'Collateral is already registered for this case' });
}
