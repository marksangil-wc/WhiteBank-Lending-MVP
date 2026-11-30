import { randomUUID } from 'crypto';
import request from 'supertest';
import { LoanProduct } from '../entities';
import { CommitteeReview, CommitteeVote } from '../entities/modules/home-loan';
import { bootHarness, Harness, PHP } from '../test/harness';

describe('F5 secured home loan through committee (integration)', () => {
  let h: Harness;
  let officer: string, officer2: string, ana: string, sam: string, paolo: string, ops: string, ops2: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const COLLATERAL = { type: 'CONDO_UNIT', titleNumber: 'CCT-SIM-0451', address: 'Unit 12B, Skyline Residences, Makati (synthetic)', developerName: 'SIM-DEV Skyline Residences', developerAccount: 'SIM-DEV-SKYLINE-001' };

  beforeAll(async () => {
    h = await bootHarness();
    [officer, officer2, ana, sam, paolo, ops, ops2] = await Promise.all([
      'officer@whitebank.test', 'officer2@whitebank.test', 'approver@whitebank.test', 'senior.approver@whitebank.test',
      'committee.approver@whitebank.test', 'ops@whitebank.test', 'ops2@whitebank.test',
    ].map((e) => h.token(e)));
  });
  afterEach(() => h?.sim.set('appraisal', 'ok'));
  afterAll(() => h?.close());

  const hl = () => h.ds.getRepository(LoanProduct).findOneByOrFail({ code: 'HL-STD' });
  async function draft(amount = 4_500_000) {
    const [a, p] = await Promise.all([h.applicant('Carlo Mendoza'), hl()]);
    const { body } = await http().post('/applications').set(as(officer))
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(amount), tenorMonths: 240, purpose: 'Condo purchase', consent: true }).expect(201);
    return body.id as string;
  }
  async function appraised(amount?: number) {
    const id = await draft(amount);
    await http().post(`/applications/${id}/collateral`).set(as(officer)).send(COLLATERAL).expect(201);
    await http().post(`/applications/${id}/collateral/appraisal`).set(as(officer)).expect(201);
    return id;
  }
  async function recommended(amount?: number) {
    const id = await appraised(amount);
    await http().post(`/applications/${id}/submit`).set(as(officer)).expect(201);
    await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'APPROVE', note: 'Strong income' }).expect(201);
    return id;
  }
  async function inCommittee() {
    const id = await recommended();
    await http().post(`/applications/${id}/committee/refer`).set(as(ana)).expect(201);
    return id;
  }
  const vote = (id: string, t: string, v: 'APPROVE' | 'DECLINE', conditions?: string) =>
    http().post(`/applications/${id}/committee/vote`).set(as(t)).send({ vote: v, conditions });

  describe('B1 collateral and appraisal', () => {
    it('registers collateral and records the ₱5.6M appraisal with LTV', async () => {
      const id = await appraised();
      const c = await http().get(`/applications/${id}/collateral`).set(as(officer)).expect(200);
      expect(c.body.collateral).toMatchObject({ appraisedValueCentavos: PHP(5_600_000), lienRegistered: false, insured: false });
      expect(c.body.ltvBps).toBe(8036);
    });
    it('appraisal outage records nothing and returns 503; a retry works', async () => {
      const id = await draft();
      await http().post(`/applications/${id}/collateral`).set(as(officer)).send(COLLATERAL).expect(201);
      h.sim.set('appraisal', 'outage');
      const r = await http().post(`/applications/${id}/collateral/appraisal`).set(as(officer)).expect(503);
      expect(r.body.error).toBe('APPRAISAL_UNAVAILABLE');
      const c = await http().get(`/applications/${id}/collateral`).set(as(officer)).expect(200);
      expect(c.body.collateral.appraisedValueCentavos).toBeNull();
      h.sim.set('appraisal', 'ok');
      await http().post(`/applications/${id}/collateral/appraisal`).set(as(officer)).expect(201);
    });
    it('rejects invalid input, duplicates, unsecured products and wrong roles', async () => {
      const id = await draft();
      await http().post(`/applications/${id}/collateral`).set(as(officer)).send({ ...COLLATERAL, developerAccount: 'ACME' }).expect(400);
      await http().post(`/applications/${id}/collateral`).set(as(ana)).send(COLLATERAL).expect(403);
      await http().post(`/applications/${id}/collateral`).set(as(officer)).send(COLLATERAL).expect(201);
      await http().post(`/applications/${id}/collateral`).set(as(officer)).send(COLLATERAL).expect(409);
      await http().post(`/applications/${id}/collateral/appraisal`).set(as(ops)).expect(403);
      const [a, p] = await Promise.all([h.applicant('Maria Santos'), h.product()]);
      const pl = await http().post('/applications').set(as(officer)).send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(100_000), tenorMonths: 12, purpose: 'x', consent: true }).expect(201);
      await http().post(`/applications/${pl.body.id}/collateral`).set(as(officer)).send(COLLATERAL).expect(409);
    });
  });

  describe('B2 LTV at submit', () => {
    it('submitting a secured case without an appraisal is 409', async () => {
      const id = await draft();
      const r = await http().post(`/applications/${id}/submit`).set(as(officer)).expect(409);
      expect(r.body.error).toBe('APPRAISAL_REQUIRED');
    });
    it('Carlo refers with LTV_ABOVE_CAP 80.4%; the appraised value is in the decision inputs and reproduces', async () => {
      const id = await appraised();
      const s = await http().post(`/applications/${id}/submit`).set(as(officer)).expect(201);
      expect(s.body.application.status).toBe('REFERRED');
      const d = s.body.decision;
      expect(d.reasonCodes.map((r: { code: string }) => r.code)).toEqual(expect.arrayContaining(['LTV_ABOVE_CAP', 'ABOVE_AUTO_LIMIT']));
      expect(d.ruleResults.find((r: { code: string }) => r.code === 'LTV').detail).toBe('LTV 80.4% of appraised value');
      expect(d.inputs).toMatchObject({ secured: true, appraisedValueCentavos: PHP(5_600_000) });
      const rep = await http().get(`/applications/${id}/decisions/${d.id}/reproduce`).set(as(officer)).expect(200);
      expect(rep.body.reproducible).toBe(true);
    });
  });

  describe('B3 credit committee', () => {
    it('regression: a counter-offer above the LTV cap is refused; one within it is accepted', async () => {
      const id = await appraised();
      await http().post(`/applications/${id}/submit`).set(as(officer)).expect(201);
      const r = await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'COUNTER_OFFER', counterAmountCentavos: PHP(10_000_000), counterTenorMonths: 240 }).expect(409);
      expect(r.body.error).toBe('LTV_ABOVE_CAP');
      await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'COUNTER_OFFER', counterAmountCentavos: PHP(4_400_000), counterTenorMonths: 240 }).expect(201); // 78.6%
    });

    it('regression: the counter-offer LTV check still applies to decisions stored without a cap (pre-F5)', async () => {
      const id = await appraised();
      await http().post(`/applications/${id}/submit`).set(as(officer)).expect(201);
      await h.ds.query(`UPDATE "decision_records" SET "inputs" = jsonb_set("inputs", '{ruleset}', ("inputs"->'ruleset') - 'ltvCapBps') WHERE "applicationId" = $1`, [id]);
      const r = await http().post(`/applications/${id}/recommend`).set(as(officer)).send({ action: 'COUNTER_OFFER', counterAmountCentavos: PHP(10_000_000), counterTenorMonths: 240 }).expect(409);
      expect(r.body.error).toBe('LTV_ABOVE_CAP');
    });

    it('a single approver cannot approve ₱4.5M; refer moves it to COMMITTEE_REVIEW', async () => {
      const id = await recommended();
      const d = await http().post(`/applications/${id}/decide`).set(as(sam)).send({ decision: 'APPROVE' }).expect(403);
      expect(d.body.error).toBe('AUTHORITY_EXCEEDED');
      await http().post(`/applications/${id}/committee/refer`).set(as(officer)).expect(403);
      const r = await http().post(`/applications/${id}/committee/refer`).set(as(ana)).expect(201);
      expect(r.body.application.status).toBe('COMMITTEE_REVIEW');
      await http().post(`/applications/${id}/decide`).set(as(sam)).send({ decision: 'APPROVE' }).expect(409);
    });
    it('a case within an approver’s authority cannot go to committee', async () => {
      const id = await recommended(500_000);
      await http().post(`/applications/${id}/committee/refer`).set(as(ana)).expect(409);
      await http().post(`/applications/${id}/decide`).set(as(sam)).send({ decision: 'APPROVE' }).expect(201);
    });
    it('majority approve at quorum → APPROVED with conditions and minutes', async () => {
      const id = await inCommittee();
      const v1 = await vote(id, ana, 'APPROVE', 'Fire insurance with the bank as loss payee').expect(201);
      expect(v1.body.application.status).toBe('COMMITTEE_REVIEW');
      await vote(id, ana, 'DECLINE').expect(409); // double vote
      await vote(id, paolo, 'DECLINE').expect(201);
      const v3 = await vote(id, sam, 'APPROVE').expect(201);
      expect(v3.body.application.status).toBe('APPROVED');
      const c = await http().get(`/applications/${id}/committee`).set(as(ana)).expect(200);
      expect(c.body.review).toMatchObject({ status: 'APPROVED', conditions: expect.stringContaining('Fire insurance') });
      expect(c.body.review.minutes).toContain('Outcome: APPROVED (2 approve, 1 decline)');
      expect(c.body.votes).toHaveLength(3);
    });
    it('majority decline → DECLINED', async () => {
      const id = await inCommittee();
      await vote(id, ana, 'DECLINE').expect(201);
      await vote(id, paolo, 'DECLINE').expect(201);
      const r = await vote(id, sam, 'APPROVE').expect(201);
      expect(r.body.application.status).toBe('DECLINED');
    });
    it('non-approvers cannot vote; invalid votes are 400; the recommender cannot vote', async () => {
      const id = await inCommittee();
      await vote(id, officer, 'APPROVE').expect(403);
      await vote(id, officer2, 'APPROVE').expect(403);
      await http().post(`/applications/${id}/committee/vote`).set(as(ana)).send({ vote: 'MAYBE' }).expect(400);
      // Recommender check: make an approver the preparer of the latest recommendation.
      await h.ds.query(`UPDATE recommendations SET "preparedById" = (SELECT id FROM users WHERE email = 'approver@whitebank.test') WHERE "applicationId" = $1`, [id]);
      const r = await vote(id, ana, 'APPROVE').expect(403);
      expect(r.body.message).toMatch(/recommended this case/);
    });
    it('concurrent final votes produce exactly one outcome', async () => {
      const id = await inCommittee();
      await vote(id, ana, 'APPROVE').expect(201);
      const [a, b] = await Promise.all([vote(id, paolo, 'APPROVE'), vote(id, sam, 'DECLINE')]);
      expect([a.status, b.status].sort()).toEqual([201, 201]);
      const review = await h.ds.getRepository(CommitteeReview).findOneByOrFail({ applicationId: id });
      expect(await h.ds.getRepository(CommitteeVote).countBy({ reviewId: review.id })).toBe(3);
      expect(review.status).toBe('APPROVED');
      const decided = await h.ds.query(`SELECT count(*)::int AS n FROM activity_events WHERE "applicationId" = $1 AND action IN ('APPROVED_BY_COMMITTEE','DECLINED_BY_COMMITTEE')`, [id]);
      expect(decided[0].n).toBe(1);
      const late = await vote(id, officer2, 'APPROVE');
      expect(late.status).toBe(403);
    });
  });

  describe('B4 security and developer payout', () => {
    async function accepted() {
      const id = await inCommittee();
      await vote(id, ana, 'APPROVE', 'Lien registered before release').expect(201);
      await vote(id, sam, 'APPROVE').expect(201);
      await vote(id, paolo, 'APPROVE').expect(201);
      await http().post(`/applications/${id}/offer/accept`).set(as(officer)).expect(201);
      return id;
    }
    it('checklist blocks booking without lien and insurance', async () => {
      const id = await accepted();
      const cl = await http().get(`/applications/${id}/booking/checklist`).set(as(ops)).expect(200);
      expect(cl.body.allOk).toBe(false);
      const r = await http().post(`/applications/${id}/booking/prepare`).set(as(ops)).expect(409);
      expect(r.body.message).toMatch(/Lien registered.*insurance/i);
      await http().post(`/applications/${id}/collateral/lien`).set(as(ops)).send({ reference: 'SIM-LRA-001' }).expect(201);
      await http().post(`/applications/${id}/booking/prepare`).set(as(ops)).expect(409);
    });
    it('only operations sets lien/insurance, on accepted offers', async () => {
      const id = await accepted();
      await http().post(`/applications/${id}/collateral/lien`).set(as(officer)).send({ reference: 'x' }).expect(403);
      await http().post(`/applications/${id}/collateral/insurance`).set(as(ops)).send({ reference: '' }).expect(400);
      const early = await recommended();
      await http().post(`/applications/${early}/collateral/lien`).set(as(ops)).send({ reference: 'x' }).expect(404); // not visible to ops yet
    });
    it('full F5 path: book with two people and pay the developer; reconciliation checks the payee', async () => {
      const id = await accepted();
      await http().post(`/applications/${id}/collateral/lien`).set(as(ops)).send({ reference: 'SIM-LRA-001' }).expect(201);
      await http().post(`/applications/${id}/collateral/insurance`).set(as(ops)).send({ reference: 'SIM-INS-001' }).expect(201);
      const p = await http().post(`/applications/${id}/booking/prepare`).set(as(ops)).expect(201);
      expect(p.body.bookingRequest.destinationAccount).toBe('SIM-DEV-SKYLINE-001');
      const b = await http().post(`/applications/${id}/booking/confirm`).set(as(ops2)).set('Idempotency-Key', randomUUID()).expect(201);
      expect(b.body.loanAccount.principalCentavos).toBe(PHP(4_500_000));
      expect(b.body.schedule).toHaveLength(240);
      const d = await http().post(`/applications/${id}/disburse`).set(as(ops)).set('Idempotency-Key', randomUUID()).expect(201);
      expect(d.body.disbursement.destination).toBe('SIM-DEV-SKYLINE-001');
      const rec = await http().get(`/applications/${id}/reconciliation`).set(as(ops)).expect(200);
      expect(rec.body.allOk).toBe(true);
      expect(rec.body.checks.map((c: { check: string }) => c.check)).toContain('Payout went to the developer named on the offer');
      const detail = await http().get(`/applications/${id}`).set(as(officer)).expect(200);
      const actions = detail.body.activity.map((a: { action: string }) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['COLLATERAL_REGISTERED', 'APPRAISAL_RECEIVED', 'REFERRED_TO_COMMITTEE', 'COMMITTEE_VOTE_CAST', 'APPROVED_BY_COMMITTEE', 'LIEN_REGISTERED', 'INSURANCE_RECORDED', 'FUNDS_DISBURSED']));
    });
  });
});
