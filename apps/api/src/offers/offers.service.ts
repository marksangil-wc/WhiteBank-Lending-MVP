import { ConflictException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ESIGN_PORT, ESignaturePort, ESignatureResult, ProviderUnavailableError } from '@whitebank/contracts';
import { AuthUser } from '../auth/auth.guard';
import { ApplicationsService } from '../applications/applications.service';
import { Application, Offer, User } from '../entities';
import { WorkflowService } from '../workflow/workflow.service';
import { approvedTerms, decidedRateBps, disclose, disclosureHash } from './terms';

const OFFERABLE = ['AUTO_APPROVED', 'APPROVED'];

@Injectable()
export class OffersService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly workflow: WorkflowService,
    private readonly apps: ApplicationsService,
    @Inject(ESIGN_PORT) private readonly esign: ESignaturePort,
  ) {}

  /** The disclosure for the approved terms (before signing) or the signed offer (after). */
  async get(id: string, user: AuthUser) {
    const app = await this.apps.getVisible(id, user);
    const signed = await this.ds.getRepository(Offer).findOne({ where: { applicationId: id } });
    if (signed) return { signed: true, offer: signed };
    if (!OFFERABLE.includes(app.status)) throw new ConflictException(`Case is ${app.status}; there is no offer yet`);
    const t = await approvedTerms(this.ds.manager, app);
    return { signed: false, disclosure: disclose(t.principalCentavos, t.tenorMonths, await decidedRateBps(this.ds.manager, id)) };
  }

  /**
   * Sends the disclosure for e-signature (simulated: the borrower signs at once) and records acceptance.
   * The provider key is fixed per case and the signature is bound to the disclosure hash, so a retry after a
   * lost response returns the same envelope and can never attach a signature to different terms.
   */
  async accept(id: string, user: AuthUser) {
    const app = await this.apps.getVisible(id, user);
    if (!OFFERABLE.includes(app.status)) throw new ConflictException(`Case is ${app.status}; only an approved case can be offered`);
    const t = await approvedTerms(this.ds.manager, app);
    const d = disclose(t.principalCentavos, t.tenorMonths, await decidedRateBps(this.ds.manager, id));
    const hash = disclosureHash(id, d);

    let sig: ESignatureResult;
    try {
      sig = await this.esign.requestSignature({ idempotencyKey: `esign-${id}`, applicationId: id, signerName: app.applicant.fullName, documentHash: hash });
    } catch (e) {
      if (!(e instanceof ProviderUnavailableError)) throw e;
      await this.ds.transaction((m) => this.workflow.log(m, id, user, 'OFFER_SIGNATURE_FAILED', app.status, app.status, { provider: 'esign', mode: e.mode }));
      throw new ServiceUnavailableException({ statusCode: 503, error: 'ESIGN_UNAVAILABLE', message: 'The e-signature service did not confirm. Nothing is duplicated: send it again to retry safely.' });
    }
    if (sig.documentHash !== hash) throw new ConflictException('Signed document does not match the offer terms');

    return this.ds.transaction(async (m) => {
      const locked = await m.findOne(Application, { where: { id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
      if (!locked || !OFFERABLE.includes(locked.status)) {
        const existing = await m.findOne(Offer, { where: { applicationId: id } });
        if (existing) return { application: locked, offer: existing, replayed: true };
        throw new ConflictException(`Case is ${locked?.status}; only an approved case can be offered`);
      }
      // Terms are re-derived under the lock: the signature must cover exactly what will be stored.
      const tLocked = await approvedTerms(m, { ...app, status: locked.status });
      if (disclosureHash(id, disclose(tLocked.principalCentavos, tLocked.tenorMonths, await decidedRateBps(m, id))) !== hash) {
        throw new ConflictException('The approved terms changed while the offer was being signed; send it again');
      }
      const offer = await m.save(Offer, m.create(Offer, {
        applicationId: id, ...d, documentHash: hash, envelopeId: sig.envelopeId, signedAt: new Date(sig.signedAt), sentBy: { id: user.id } as User,
      }));
      await this.workflow.transition(m, locked, 'OFFER_ACCEPTED', user, 'OFFER_SIGNED', {
        envelopeId: sig.envelopeId, principalCentavos: d.principalCentavos, tenorMonths: d.tenorMonths, instalmentCentavos: d.instalmentCentavos, source: sig.source,
      });
      return { application: locked, offer, replayed: false };
    });
  }
}
