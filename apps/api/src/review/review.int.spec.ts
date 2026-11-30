import request from 'supertest';
import { bootHarness, Harness, PHP } from '../test/harness';

describe('Review and approval API (integration)', () => {
  let h: Harness;
  let officer: string, approver: string, senior: string, ops: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    h = await bootHarness();
    [officer, approver, senior, ops] = await Promise.all([
      h.token('officer@whitebank.test'), h.token('approver@whitebank.test'),
      h.token('senior.approver@whitebank.test'), h.token('ops@whitebank.test'),
    ]);
  });
  afterAll(() => h?.close());

  async function submitted(name: string, amount: number, tenor: number) {
    const [a, p] = await Promise.all([h.applicant(name), h.product()]);
    const { body } = await http().post('/applications').set(as(officer))
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(amount), tenorMonths: tenor, purpose: 'Test', consent: true }).expect(201);
    const s = await http().post(`/applications/${body.id}/submit`).set(as(officer)).expect(201);
    return { id: body.id as string, status: s.body.application.status as string };
  }

  it('F2: referred → counter-offer ₱120k → approver within authority → APPROVED at counter terms', async () => {
    const { id, status } = await submitted('Joel Reyes', 200_000, 36);
    expect(status).toBe('REFERRED');
    await http().post(`/applications/${id}/recommend`).set(as(officer))
      .send({ action: 'COUNTER_OFFER', counterAmountCentavos: PHP(120_000), counterTenorMonths: 36, note: 'Statements support ₱120k' }).expect(201);
    const d = await http().post(`/applications/${id}/decide`).set(as(approver)).send({ decision: 'APPROVE' }).expect(201);
    expect(d.body.application.status).toBe('APPROVED');
    expect(d.body.approval).toMatchObject({ approvedAmountCentavos: PHP(120_000), approvedTenorMonths: 36, decision: 'APPROVED' });

    const detail = await http().get(`/applications/${id}`).set(as(officer)).expect(200);
    expect(detail.body.activity.map((e: { action: string }) => e.action)).toEqual([
      'APPLICATION_CREATED', 'APPLICATION_SUBMITTED', 'AUTOMATED_DECISION', 'RECOMMENDATION_MADE', 'APPROVED_BY_APPROVER',
    ]);
    expect(detail.body.activity[4].actorLabel).toBe('Ana Approver (APPROVER)');
  });

  it('blocks an approver above their authority, then escalation lets a senior approver approve', async () => {
    const { id } = await submitted('Joel Reyes', 200_000, 36);
    await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE' }).expect(201);

    const blocked = await http().post(`/applications/${id}/decide`).set(as(approver)).send({ decision: 'APPROVE' }).expect(403);
    expect(blocked.body.error).toBe('AUTHORITY_EXCEEDED');
    const still = await http().get(`/applications/${id}`).set(as(approver));
    expect(still.body.application.status).toBe('RECOMMENDED');
    expect(still.body.approvals).toHaveLength(0);

    await http().post(`/applications/${id}/escalate`).set(as(approver)).send({ note: 'Above my ₱150k limit' }).expect(201);
    await http().post(`/applications/${id}/decide`).set(as(approver)).send({ decision: 'APPROVE' }).expect(403);
    const ok = await http().post(`/applications/${id}/decide`).set(as(senior)).send({ decision: 'APPROVE' }).expect(201);
    expect(ok.body.application.status).toBe('APPROVED');
  });

  it('regression: once escalated, the escalating approver cannot decline it either; the senior approver can', async () => {
    const { id } = await submitted('Joel Reyes', 200_000, 36);
    await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE' }).expect(201);
    await http().post(`/applications/${id}/escalate`).set(as(approver)).send({}).expect(201);
    const r = await http().post(`/applications/${id}/decide`).set(as(approver)).send({ decision: 'DECLINE' }).expect(403);
    expect(r.body.error).toBe('AUTHORITY_EXCEEDED');
    const d = await http().post(`/applications/${id}/decide`).set(as(senior)).send({ decision: 'DECLINE', note: 'Too large' }).expect(201);
    expect(d.body.application.status).toBe('DECLINED');
  });

  it('refuses escalation of a case within the approver\'s own authority', async () => {
    const { id } = await submitted('Joel Reyes', 100_000, 24);
    await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE' }).expect(201);
    await http().post(`/applications/${id}/escalate`).set(as(approver)).send({}).expect(403);
  });

  it('lets an approver decline without any authority limit check', async () => {
    const { id } = await submitted('Joel Reyes', 200_000, 36);
    await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE' }).expect(201);
    const d = await http().post(`/applications/${id}/decide`).set(as(approver)).send({ decision: 'DECLINE', note: 'Not convinced' }).expect(201);
    expect(d.body.application.status).toBe('DECLINED');
  });

  describe('role boundaries', () => {
    it('a loan officer cannot approve', async () => {
      const { id } = await submitted('Joel Reyes', 200_000, 36);
      await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE' }).expect(201);
      await http().post(`/applications/${id}/decide`).set(as(officer)).send({ decision: 'APPROVE' }).expect(403);
    });
    it('an approver cannot recommend', async () => {
      const { id } = await submitted('Joel Reyes', 200_000, 36);
      await http().post(`/applications/${id}/recommend`).set(as(approver)).send({ action: 'APPROVE' }).expect(403);
    });
    it('operations can neither recommend nor approve', async () => {
      const { id } = await submitted('Joel Reyes', 200_000, 36);
      await http().post(`/applications/${id}/recommend`).set(as(ops)).send({ action: 'APPROVE' }).expect(403);
      await http().post(`/applications/${id}/decide`).set(as(ops)).send({ decision: 'APPROVE' }).expect(403);
    });
  });

  describe('overrides', () => {
    it('approving an auto-declined (DTI) case needs a reason; with one it goes to an approver', async () => {
      const { id, status } = await submitted('Liza Navarro', 300_000, 36);
      expect(status).toBe('AUTO_DECLINED');
      const r = await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE' }).expect(400);
      expect(r.body.message).toMatch(/override reason/);
      const ok = await http().post(`/applications/${id}/recommend`).set(as(officer))
        .send({ action: 'COUNTER_OFFER', counterAmountCentavos: PHP(100_000), counterTenorMonths: 36, overrideReasonCode: 'REDUCED_EXPOSURE' }).expect(201);
      expect(ok.body.recommendation.overrideReasonCode).toBe('REDUCED_EXPOSURE');
      const detail = await http().get(`/applications/${id}`).set(as(officer));
      expect(detail.body.activity.at(-1).payload).toMatchObject({ isOverride: true, overrideReasonCode: 'REDUCED_EXPOSURE' });
    });

    it('a sanctions decline cannot be overridden', async () => {
      const { id } = await submitted('Ramon Cruz', 50_000, 12);
      const r = await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE', overrideReasonCode: 'OTHER', note: 'x' }).expect(422);
      expect(r.body.message).toMatch(/SANCTIONS_MATCH/);
    });

    it('regression: an approver cannot approve a sanctions decline via a DECLINE recommendation', async () => {
      const { id } = await submitted('Ramon Cruz', 50_000, 12);
      await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'DECLINE' }).expect(201);
      const r = await http().post(`/applications/${id}/decide`).set(as(approver)).send({ decision: 'APPROVE', overrideReasonCode: 'EXISTING_RELATIONSHIP' }).expect(422);
      expect(r.body.message).toMatch(/SANCTIONS_MATCH/);
      const d = await http().get(`/applications/${id}`).set(as(approver));
      expect(d.body.application.status).toBe('RECOMMENDED');
      expect(d.body.approvals).toHaveLength(0);
      await http().post(`/applications/${id}/decide`).set(as(approver)).send({ decision: 'DECLINE' }).expect(201);
    });

    it('an approver approving against a decline recommendation needs a reason', async () => {
      const { id } = await submitted('Joel Reyes', 100_000, 24);
      await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'DECLINE', note: 'Weak file' }).expect(201);
      await http().post(`/applications/${id}/decide`).set(as(approver)).send({ decision: 'APPROVE' }).expect(400);
      await http().post(`/applications/${id}/decide`).set(as(approver)).send({ decision: 'APPROVE', overrideReasonCode: 'VERIFIED_INCOME_HIGHER' }).expect(201);
    });
  });

  describe('invalid input and state', () => {
    it('rejects a counter-offer outside product limits', async () => {
      const { id } = await submitted('Joel Reyes', 200_000, 36);
      await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'COUNTER_OFFER', counterAmountCentavos: PHP(5_000), counterTenorMonths: 36 }).expect(400);
      await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'COUNTER_OFFER', counterTenorMonths: 36 }).expect(400);
    });
    it('rejects recommending an auto-approved case', async () => {
      const { id } = await submitted('Maria Santos', 150_000, 24);
      await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE' }).expect(409);
    });
    it('rejects deciding a case with no recommendation (approver cannot even see it)', async () => {
      const { id } = await submitted('Joel Reyes', 200_000, 36);
      await http().post(`/applications/${id}/decide`).set(as(approver)).send({ decision: 'APPROVE' }).expect(404);
    });
    it('two approvals at once: exactly one succeeds', async () => {
      const { id } = await submitted('Joel Reyes', 100_000, 24);
      await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE' }).expect(201);
      const rs = await Promise.all([approver, senior].map((t) => http().post(`/applications/${id}/decide`).set(as(t)).send({ decision: 'APPROVE' })));
      expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
      const d = await http().get(`/applications/${id}`).set(as(approver));
      expect(d.body.approvals).toHaveLength(1);
    });
  });
});
