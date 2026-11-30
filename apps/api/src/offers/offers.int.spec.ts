import request from 'supertest';
import { LoanAccount, Offer, SimESignEnvelope } from '../entities';
import { bootHarness, Harness, PHP } from '../test/harness';

describe('Offer acceptance, e-signature and pre-booking checklist (integration)', () => {
  let h: Harness;
  let officer: string, approver: string, ops: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    h = await bootHarness();
    [officer, approver, ops] = await Promise.all([h.token('officer@whitebank.test'), h.token('approver@whitebank.test'), h.token('ops@whitebank.test')]);
  });
  afterEach(() => h?.sim.set('esign', 'ok'));
  afterAll(() => h?.close());

  async function autoApproved() {
    const [a, p] = await Promise.all([h.applicant('Maria Santos'), h.product()]);
    const { body } = await http().post('/applications').set(as(officer))
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(150_000), tenorMonths: 24, purpose: 'Renovation', consent: true }).expect(201);
    await http().post(`/applications/${body.id}/submit`).set(as(officer)).expect(201);
    return body.id as string;
  }
  const accept = (id: string, t = officer) => http().post(`/applications/${id}/offer/accept`).set(as(t));

  it('F1: shows the disclosure, records the e-signature and moves to OFFER_ACCEPTED', async () => {
    const id = await autoApproved();
    const pre = await http().get(`/applications/${id}/offer`).set(as(officer)).expect(200);
    expect(pre.body).toMatchObject({ signed: false, disclosure: { principalCentavos: PHP(150_000), tenorMonths: 24, instalmentCentavos: '793066', effectiveAnnualRateBps: 2682 } });

    const r = await accept(id).expect(201);
    expect(r.body.application.status).toBe('OFFER_ACCEPTED');
    expect(r.body.offer.envelopeId).toMatch(/^SIM-ENV-/);
    expect(r.body.offer.totalInterestCentavos).toBe(pre.body.disclosure.totalInterestCentavos);

    const after = await http().get(`/applications/${id}/offer`).set(as(ops)).expect(200);
    expect(after.body.signed).toBe(true);
    const d = await http().get(`/applications/${id}`).set(as(officer));
    expect(d.body.activity.at(-1)).toMatchObject({ action: 'OFFER_SIGNED', toStatus: 'OFFER_ACCEPTED' });
  });

  it('booking is impossible until the offer is signed', async () => {
    const id = await autoApproved();
    await http().post(`/applications/${id}/booking/prepare`).set(as(ops)).expect(404); // not yet in ops' queue
  });

  it.each([['approver'], ['ops']])('%s cannot accept an offer', async (who) => {
    const id = await autoApproved();
    await accept(id, who === 'approver' ? approver : ops).expect(403);
  });

  it('cannot accept an offer twice', async () => {
    const id = await autoApproved();
    await accept(id).expect(201);
    await accept(id).expect(409);
    expect(await h.ds.getRepository(Offer).count({ where: { applicationId: id } })).toBe(1);
  });

  it('e-signature outage: nothing changes and a retry succeeds', async () => {
    const id = await autoApproved();
    h.sim.set('esign', 'outage');
    const r = await accept(id).expect(503);
    expect(r.body.error).toBe('ESIGN_UNAVAILABLE');
    const mid = await http().get(`/applications/${id}`).set(as(officer));
    expect(mid.body.application.status).toBe('AUTO_APPROVED');
    expect(mid.body.activity.at(-1)).toMatchObject({ action: 'OFFER_SIGNATURE_FAILED' });
    h.sim.set('esign', 'ok');
    await accept(id).expect(201);
  });

  it('e-signature timeout (signed, reply lost): the retry records the same envelope once', async () => {
    const id = await autoApproved();
    h.sim.set('esign', 'timeout');
    await accept(id).expect(503);
    const env = await h.ds.getRepository(SimESignEnvelope).findOneByOrFail({ applicationId: id });
    h.sim.set('esign', 'ok');
    const r = await accept(id).expect(201);
    expect(r.body.offer.envelopeId).toBe(env.envelopeId);
    expect(await h.ds.getRepository(SimESignEnvelope).count({ where: { applicationId: id } })).toBe(1);
  });

  it('the pre-booking checklist passes after signing and blocks prepare when terms were altered', async () => {
    const id = await autoApproved();
    await accept(id).expect(201);
    const ok = await http().get(`/applications/${id}/booking/checklist`).set(as(ops)).expect(200);
    expect(ok.body.allOk).toBe(true);
    expect(ok.body.items.map((i: { item: string }) => i.item)).toEqual([
      'Consent recorded', 'Decision record stored', 'Approved (automatically or by an approver)', 'Offer signed by the borrower', 'Signed terms match the approval and decided rate',
    ]);

    await h.ds.getRepository(Offer).update({ applicationId: id }, { principalCentavos: PHP(160_000) });
    const bad = await http().get(`/applications/${id}/booking/checklist`).set(as(ops)).expect(200);
    expect(bad.body.allOk).toBe(false);
    const r = await http().post(`/applications/${id}/booking/prepare`).set(as(ops)).expect(409);
    expect(r.body.error).toBe('CHECKLIST_FAILED');
    expect(await h.ds.getRepository(LoanAccount).count({ where: { applicationId: id } })).toBe(0);
  });
});
