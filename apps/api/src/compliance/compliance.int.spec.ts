import request from 'supertest';
import { bootHarness, Harness, PHP } from '../test/harness';

describe('AML escalation to Compliance — PRD F6 (integration)', () => {
  let h: Harness;
  let officer: string, approver: string, compliance: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    h = await bootHarness();
    [officer, approver, compliance] = await Promise.all([h.token('officer@whitebank.test'), h.token('approver@whitebank.test'), h.token('compliance@whitebank.test')]);
  });
  afterAll(() => h?.close());

  async function create(name: string, amount: number, tenor: number, submit = true) {
    const [a, p] = await Promise.all([h.applicant(name), h.product()]);
    const { body } = await http().post('/applications').set(as(officer))
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(amount), tenorMonths: tenor, purpose: 'Test', consent: true }).expect(201);
    if (submit) await http().post(`/applications/${body.id}/submit`).set(as(officer)).expect(201);
    return body.id as string;
  }

  it('F6: a sanctions hit auto-declines and escalates to Compliance in one step', async () => {
    const id = await create('Ramon Cruz', 50_000, 12);
    const d = await http().get(`/applications/${id}`).set(as(compliance)).expect(200);
    expect(d.body.application.status).toBe('AUTO_DECLINED');
    expect(d.body.escalation).toMatchObject({ status: 'OPEN', watchlist: ['SIM-OFAC-SDN'] });
    expect(d.body.activity.map((e: { action: string }) => e.action)).toEqual(['APPLICATION_CREATED', 'APPLICATION_SUBMITTED', 'AUTOMATED_DECISION', 'COMPLIANCE_ESCALATED']);
    const list = await http().get('/compliance/escalations').set(as(compliance)).expect(200);
    expect(list.body.find((e: { applicationId: string }) => e.applicationId === id)).toMatchObject({ applicant: 'Ramon Cruz', status: 'OPEN' });
  });

  it('no escalation for a decline without a sanctions hit', async () => {
    const id = await create('Liza Navarro', 300_000, 36);
    expect((await http().get(`/applications/${id}`).set(as(compliance))).body.escalation).toBeNull();
  });

  it('Compliance reviews with a required note, once; the loan decision does not change', async () => {
    const id = await create('Ramon Cruz', 50_000, 12);
    const { body } = await http().get(`/applications/${id}`).set(as(compliance));
    const eid = body.escalation.id;
    await http().post(`/compliance/escalations/${eid}/review`).set(as(compliance)).send({ note: '   ' }).expect(400);
    const r = await http().post(`/compliance/escalations/${eid}/review`).set(as(compliance)).send({ note: 'Confirmed true match; reported' }).expect(201);
    expect(r.body).toMatchObject({ status: 'REVIEWED', reviewNote: 'Confirmed true match; reported' });
    await http().post(`/compliance/escalations/${eid}/review`).set(as(compliance)).send({ note: 'again' }).expect(409);
    const after = await http().get(`/applications/${id}`).set(as(compliance));
    expect(after.body.application.status).toBe('AUTO_DECLINED');
    expect(after.body.activity.at(-1)).toMatchObject({ action: 'COMPLIANCE_REVIEWED' });
  });

  it('Compliance is read-only: sees every case but cannot act on any', async () => {
    const draft = await create('Maria Santos', 150_000, 24, false);
    await http().get(`/applications/${draft}`).set(as(compliance)).expect(200);
    await http().post(`/applications/${draft}/submit`).set(as(compliance)).expect(403);
    await http().post(`/applications`).set(as(compliance)).send({}).expect(403);
    const joel = await create('Joel Reyes', 200_000, 36);
    await http().post(`/applications/${joel}/recommend`).set(as(compliance)).send({ action: 'APPROVE' }).expect(403);
    await http().post(`/applications/${joel}/decide`).set(as(compliance)).send({ decision: 'APPROVE' }).expect(403);
    await http().post(`/applications/${joel}/booking/prepare`).set(as(compliance)).expect(403);
  });

  it('only Compliance can see or review escalations', async () => {
    await http().get('/compliance/escalations').set(as(officer)).expect(403);
    await http().get('/compliance/escalations').set(as(approver)).expect(403);
  });
});
