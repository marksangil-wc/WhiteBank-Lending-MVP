import request from 'supertest';
import { bootHarness, Harness, PHP } from '../test/harness';

describe('Applications API (integration)', () => {
  let h: Harness;
  let officer: string, officer2: string, approver: string, ops: string;
  const http = () => request(h.app.getHttpServer());

  beforeAll(async () => {
    h = await bootHarness();
    [officer, officer2, approver, ops] = await Promise.all([
      h.token('officer@whitebank.test'), h.token('officer2@whitebank.test'),
      h.token('approver@whitebank.test'), h.token('ops@whitebank.test'),
    ]);
  });
  afterEach(() => { (['bureau', 'kycAml'] as const).forEach((p) => h?.sim.set(p, 'ok')); });
  afterAll(() => h?.close());

  async function draft(name: string, amount: number, tenor: number, token = officer) {
    const [a, p] = await Promise.all([h.applicant(name), h.product()]);
    const r = await http().post('/applications').set('Authorization', `Bearer ${token}`)
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(amount), tenorMonths: tenor, purpose: 'Home repair', consent: true });
    return r;
  }

  describe('create', () => {
    it('rejects an application without borrower consent, and records consent when given', async () => {
      const [a, p] = await Promise.all([h.applicant('Maria Santos'), h.product()]);
      const base = { applicantId: a.id, productId: p.id, amountCentavos: PHP(150_000), tenorMonths: 24, purpose: 'Repair' };
      for (const consent of [undefined, false, 'yes']) {
        const r = await http().post('/applications').set('Authorization', `Bearer ${officer}`).send({ ...base, consent }).expect(400);
        expect(JSON.stringify(r.body.message)).toMatch(/consent/);
      }
      const ok = await http().post('/applications').set('Authorization', `Bearer ${officer}`).send({ ...base, consent: true }).expect(201);
      expect(ok.body).toMatchObject({ consentVersion: 'consent-v1' });
      expect(ok.body.consentGivenAt).toBeTruthy();
    });

    it('creates a DRAFT and logs who created it', async () => {
      const r = await draft('Maria Santos', 150_000, 24).then((x) => x.body);
      expect(r.status).toBe('DRAFT');
      const d = await http().get(`/applications/${r.id}`).set('Authorization', `Bearer ${officer}`).expect(200);
      expect(d.body.activity[0]).toMatchObject({ action: 'APPLICATION_CREATED', toStatus: 'DRAFT', actorLabel: 'Lea Officer (LOAN_OFFICER)' });
    });

    it.each([
      [10_000, 24, 'Amount must be between'],
      [600_000, 24, 'Amount must be between'],
      [150_000, 3, 'Tenor must be between'],
      [150_000, 48, 'Tenor must be between'],
    ])('rejects ₱%s over %s months (out of product limits)', async (amt, tenor, msg) => {
      const r = await draft('Maria Santos', amt, tenor);
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.body.message)).toContain(msg);
    });

    it('rejects an incomplete application', async () => {
      const r = await http().post('/applications').set('Authorization', `Bearer ${officer}`).send({ amountCentavos: '100' });
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.body.message)).toMatch(/applicantId|purpose|tenorMonths/);
    });

    it('regression: rejects a purpose of only spaces', async () => {
      const [a, p] = await Promise.all([h.applicant('Maria Santos'), h.product()]);
      const r = await http().post('/applications').set('Authorization', `Bearer ${officer}`)
        .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(150_000), tenorMonths: 24, purpose: '    ', consent: true }).expect(400);
      expect(JSON.stringify(r.body.message)).toMatch(/purpose is required/);
    });

    it('rejects fractional or negative centavo amounts', async () => {
      const [a, p] = await Promise.all([h.applicant('Maria Santos'), h.product()]);
      for (const amountCentavos of ['150000.5', '-100', '1e7']) {
        await http().post('/applications').set('Authorization', `Bearer ${officer}`)
          .send({ applicantId: a.id, productId: p.id, amountCentavos, tenorMonths: 24, purpose: 'x', consent: true }).expect(400);
      }
    });

    it.each([['approver'], ['ops']])('forbids %s from creating applications', async (who) => {
      const r = await draft('Maria Santos', 150_000, 24, who === 'approver' ? approver : ops);
      expect(r.status).toBe(403);
    });

    it('requires sign-in', async () => {
      await http().post('/applications').send({}).expect(401);
    });
  });

  describe('submit and decide', () => {
    it('F1: Maria is auto-approved with a stored, reproducible decision record', async () => {
      const { id } = (await draft('Maria Santos', 150_000, 24)).body;
      const s = await http().post(`/applications/${id}/submit`).set('Authorization', `Bearer ${officer}`).expect(201);
      expect(s.body.application.status).toBe('AUTO_APPROVED');
      expect(s.body.decision).toMatchObject({ outcome: 'AUTO_APPROVE', rulesetVersion: 'ruleset-v1', score: 742, grade: 'A' });
      expect(s.body.decision.inputs.bureau.bureauScore).toBe(702);

      const rep = await http().get(`/applications/${id}/decisions/${s.body.decision.id}/reproduce`).set('Authorization', `Bearer ${officer}`).expect(200);
      expect(rep.body.reproducible).toBe(true);

      const d = await http().get(`/applications/${id}`).set('Authorization', `Bearer ${officer}`);
      expect(d.body.activity.map((e: { action: string }) => e.action)).toEqual(['APPLICATION_CREATED', 'APPLICATION_SUBMITTED', 'AUTOMATED_DECISION']);
      expect(d.body.activity[2].actorLabel).toMatch(/System/);
    });

    it('F2: Joel is referred with reason codes', async () => {
      const { id } = (await draft('Joel Reyes', 200_000, 36)).body;
      const s = await http().post(`/applications/${id}/submit`).set('Authorization', `Bearer ${officer}`).expect(201);
      expect(s.body.application.status).toBe('REFERRED');
      expect(s.body.decision.reasonCodes.map((c: { code: string }) => c.code)).toEqual(['THIN_FILE', 'SCORE_IN_REFER_BAND']);
    });

    it('F6: Ramon is auto-declined on a sanctions hit', async () => {
      const { id } = (await draft('Ramon Cruz', 50_000, 12)).body;
      const s = await http().post(`/applications/${id}/submit`).set('Authorization', `Bearer ${officer}`).expect(201);
      expect(s.body.application.status).toBe('AUTO_DECLINED');
      expect(s.body.decision.reasonCodes[0].code).toBe('SANCTIONS_MATCH');
    });

    it('bureau outage refers the case instead of declining it', async () => {
      h.sim.set('bureau', 'outage');
      const { id } = (await draft('Maria Santos', 150_000, 24)).body;
      const s = await http().post(`/applications/${id}/submit`).set('Authorization', `Bearer ${officer}`).expect(201);
      expect(s.body.application.status).toBe('REFERRED');
      expect(s.body.decision.reasonCodes.map((c: { code: string }) => c.code)).toEqual(['BUREAU_UNAVAILABLE']);
      expect(s.body.decision.inputs.bureau).toEqual({ unavailable: 'outage' });
    });

    it('a second submit is rejected and only one decision is stored', async () => {
      const { id } = (await draft('Maria Santos', 150_000, 24)).body;
      const results = await Promise.all([1, 2].map(() => http().post(`/applications/${id}/submit`).set('Authorization', `Bearer ${officer}`)));
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const d = await http().get(`/applications/${id}`).set('Authorization', `Bearer ${officer}`);
      expect(d.body.decisions).toHaveLength(1);
    });

    it('forbids an approver from submitting', async () => {
      const { id } = (await draft('Maria Santos', 150_000, 24)).body;
      await http().post(`/applications/${id}/submit`).set('Authorization', `Bearer ${approver}`).expect(403);
    });
  });

  describe('visibility by role', () => {
    it('hides a draft from approvers and operations (404, not 403)', async () => {
      const { id } = (await draft('Maria Santos', 150_000, 24)).body;
      await http().get(`/applications/${id}`).set('Authorization', `Bearer ${approver}`).expect(404);
      await http().get(`/applications/${id}`).set('Authorization', `Bearer ${ops}`).expect(404);
      const list = await http().get('/applications').set('Authorization', `Bearer ${ops}`);
      expect(list.body.find((a: { id: string }) => a.id === id)).toBeUndefined();
    });

    it('shows a case to operations only once the borrower has accepted the offer', async () => {
      const { id } = (await draft('Maria Santos', 150_000, 24)).body;
      await http().post(`/applications/${id}/submit`).set('Authorization', `Bearer ${officer}`).expect(201);
      await http().get(`/applications/${id}`).set('Authorization', `Bearer ${ops}`).expect(404);
      await http().post(`/applications/${id}/offer/accept`).set('Authorization', `Bearer ${officer}`).expect(201);
      await http().get(`/applications/${id}`).set('Authorization', `Bearer ${ops}`).expect(200);
    });

    it('loan officers share one team queue: a colleague can see a draft', async () => {
      const { id } = (await draft('Maria Santos', 150_000, 24)).body;
      await http().get(`/applications/${id}`).set('Authorization', `Bearer ${officer2}`).expect(200);
    });
  });
});
