import request from 'supertest';
import { bootHarness, Harness, PHP } from '../test/harness';

describe('Information requests and statement analysis — PRD F2 (integration)', () => {
  let h: Harness;
  let officer: string, approver: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    h = await bootHarness();
    [officer, approver] = await Promise.all([h.token('officer@whitebank.test'), h.token('approver@whitebank.test')]);
  });
  afterEach(() => h?.sim.set('statements', 'ok'));
  afterAll(() => h?.close());

  async function referredJoel() {
    const [a, p] = await Promise.all([h.applicant('Joel Reyes'), h.product()]);
    const { body } = await http().post('/applications').set(as(officer))
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(200_000), tenorMonths: 36, purpose: 'Tuition', consent: true }).expect(201);
    const s = await http().post(`/applications/${body.id}/submit`).set(as(officer)).expect(201);
    return { id: body.id as string, submitted: s.body };
  }

  it('F2: Joel is referred at 612 (C) and the review SLA clock starts', async () => {
    const { submitted } = await referredJoel();
    expect(submitted.application.status).toBe('REFERRED');
    expect(submitted.decision).toMatchObject({ score: 612, grade: 'C', scorecardVersion: 'scorecard-v2' });
    expect(submitted.application.referredAt).toBeTruthy();
  });

  it('F2: request 3 months of statements → upload analysed → back to review → recommend', async () => {
    const { id } = await referredJoel();
    const req = await http().post(`/applications/${id}/information/request`).set(as(officer)).send({ months: 3 }).expect(201);
    expect(req.body.application.status).toBe('INFO_REQUESTED');
    expect(req.body.request).toMatchObject({ item: 'Bank statements (3 months)', status: 'OPEN' });

    await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE' }).expect(409);

    const rec = await http().post(`/applications/${id}/information/receive`).set(as(officer)).expect(201);
    expect(rec.body.application.status).toBe('REFERRED');
    expect(rec.body.request.analysis).toMatchObject({ months: 3, verifiedMonthlyIncomeCentavos: PHP(46_000), matchesDeclared: true, source: 'SIMULATED_STATEMENTS' });

    await http().post(`/applications/${id}/recommend`).set(as(officer))
      .send({ action: 'COUNTER_OFFER', counterAmountCentavos: PHP(120_000), counterTenorMonths: 36, note: 'Statements confirm income' }).expect(201);
    const d = await http().get(`/applications/${id}`).set(as(officer));
    expect(d.body.informationRequests).toHaveLength(1);
    expect(d.body.activity.map((e: { action: string }) => e.action)).toEqual(expect.arrayContaining(['INFORMATION_REQUESTED', 'INFORMATION_RECEIVED', 'RECOMMENDATION_MADE']));
  });

  it('statement analysis outage keeps the request open; a retry completes it', async () => {
    const { id } = await referredJoel();
    await http().post(`/applications/${id}/information/request`).set(as(officer)).send({ months: 3 }).expect(201);
    h.sim.set('statements', 'outage');
    expect((await http().post(`/applications/${id}/information/receive`).set(as(officer)).expect(503)).body.error).toBe('STATEMENTS_UNAVAILABLE');
    expect((await http().get(`/applications/${id}`).set(as(officer))).body.application.status).toBe('INFO_REQUESTED');
    h.sim.set('statements', 'ok');
    await http().post(`/applications/${id}/information/receive`).set(as(officer)).expect(201);
  });

  it('regression: a case waiting for documents can be withdrawn with a reason', async () => {
    const { id } = await referredJoel();
    await http().post(`/applications/${id}/information/request`).set(as(officer)).send({ months: 3 }).expect(201);
    await http().post(`/applications/${id}/withdraw`).set(as(officer)).send({ reason: ' ' }).expect(400);
    await http().post(`/applications/${id}/withdraw`).set(as(approver)).send({ reason: 'x' }).expect(403);
    const r = await http().post(`/applications/${id}/withdraw`).set(as(officer)).send({ reason: 'Borrower stopped responding' }).expect(201);
    expect(r.body.status).toBe('WITHDRAWN');
    await http().post(`/applications/${id}/information/receive`).set(as(officer)).expect(409);
  });

  it('only loan officers request information, only on referred cases, for 1–12 months', async () => {
    const { id } = await referredJoel();
    await http().post(`/applications/${id}/information/request`).set(as(approver)).send({ months: 3 }).expect(403);
    await http().post(`/applications/${id}/information/request`).set(as(officer)).send({ months: 0 }).expect(400);
    await http().post(`/applications/${id}/information/receive`).set(as(officer)).expect(409);
  });
});
