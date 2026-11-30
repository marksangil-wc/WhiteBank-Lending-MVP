import { randomUUID } from 'crypto';
import request from 'supertest';
import { Disbursement, LoanAccount, LoanProduct, ScheduleLine, SimCoreLoan, SimDisbursement } from '../entities';
import { bootHarness, Harness, PHP } from '../test/harness';

describe('Booking and disbursement API (integration)', () => {
  let h: Harness;
  let officer: string, approver: string, ops: string, ops2: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    h = await bootHarness();
    [officer, approver, ops, ops2] = await Promise.all([
      h.token('officer@whitebank.test'), h.token('approver@whitebank.test'),
      h.token('ops@whitebank.test'), h.token('ops2@whitebank.test'),
    ]);
  });
  afterEach(() => { (['core', 'disbursement'] as const).forEach((p) => h?.sim.set(p, 'ok')); });
  afterAll(() => h?.close());

  async function autoApproved() {
    const [a, p] = await Promise.all([h.applicant('Maria Santos'), h.product()]);
    const { body } = await http().post('/applications').set(as(officer))
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(150_000), tenorMonths: 24, purpose: 'Renovation', consent: true }).expect(201);
    await http().post(`/applications/${body.id}/submit`).set(as(officer)).expect(201);
    return body.id as string;
  }
  const acceptOffer = (id: string) => http().post(`/applications/${id}/offer/accept`).set(as(officer));
  async function prepared() {
    const id = await autoApproved();
    await acceptOffer(id).expect(201);
    await http().post(`/applications/${id}/booking/prepare`).set(as(ops)).expect(201);
    return id;
  }
  const confirm = (id: string, key: string, t = ops2) => http().post(`/applications/${id}/booking/confirm`).set(as(t)).set('Idempotency-Key', key);
  const disburse = (id: string, key: string, t = ops) => http().post(`/applications/${id}/disburse`).set(as(t)).set('Idempotency-Key', key);
  const accounts = (id: string) => h.ds.getRepository(LoanAccount).count({ where: { applicationId: id } });

  it('F1: auto-approved → prepared → confirmed by a second user → disbursed, and every record agrees', async () => {
    const id = await prepared();
    const b = await confirm(id, randomUUID()).expect(201);
    expect(b.body.application.status).toBe('BOOKED');
    expect(b.body.loanAccount.principalCentavos).toBe(PHP(150_000));
    expect(b.body.loanAccount.accountNumber).toMatch(/^SIM-LN-/);
    expect(b.body.schedule).toHaveLength(24);
    expect(b.body.schedule[0]).toMatchObject({ principalCentavos: expect.any(String), totalCentavos: '793066' });

    const d = await disburse(id, randomUUID()).expect(201);
    expect(d.body.application.status).toBe('DISBURSED');
    expect(d.body.disbursement.amountCentavos).toBe(PHP(150_000));

    const la = await http().get(`/applications/${id}/loan-account`).set(as(officer)).expect(200);
    expect(la.body.schedule).toHaveLength(24);
    expect(la.body.disbursement.reference).toBe(d.body.disbursement.reference);

    const rec = await http().get(`/applications/${id}/reconciliation`).set(as(ops)).expect(200);
    expect(rec.body.allOk).toBe(true);
    expect(rec.body.checks.length).toBeGreaterThanOrEqual(8);

    const detail = await http().get(`/applications/${id}`).set(as(ops));
    expect(detail.body.activity.map((e: { action: string }) => e.action).slice(-4)).toEqual(['OFFER_SIGNED', 'BOOKING_PREPARED', 'LOAN_BOOKED', 'FUNDS_DISBURSED']);
  });

  it('F2: books the approved counter-offer amount, not the requested amount', async () => {
    const [a, p] = await Promise.all([h.applicant('Joel Reyes'), h.product()]);
    const { body } = await http().post('/applications').set(as(officer))
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(200_000), tenorMonths: 36, purpose: 'Tuition', consent: true }).expect(201);
    await http().post(`/applications/${body.id}/submit`).set(as(officer)).expect(201);
    await http().post(`/applications/${body.id}/recommend`).set(as(officer)).send({ action: 'COUNTER_OFFER', counterAmountCentavos: PHP(120_000), counterTenorMonths: 36 }).expect(201);
    await http().post(`/applications/${body.id}/decide`).set(as(approver)).send({ decision: 'APPROVE' }).expect(201);
    const offer = await acceptOffer(body.id).expect(201);
    expect(offer.body.offer).toMatchObject({ principalCentavos: PHP(120_000), tenorMonths: 36 });
    await http().post(`/applications/${body.id}/booking/prepare`).set(as(ops)).expect(201);
    const b = await confirm(body.id, randomUUID()).expect(201);
    expect(b.body.loanAccount).toMatchObject({ principalCentavos: PHP(120_000), tenorMonths: 36 });
    expect((await http().get(`/applications/${body.id}/reconciliation`).set(as(ops))).body.allOk).toBe(true);
  });

  it('regression: books the rate the decision used, even if the product rate changed afterwards', async () => {
    const id = await autoApproved();
    const product = await h.product();
    await h.ds.getRepository(LoanProduct).update({ id: product.id }, { annualRateBps: 3600 });
    try {
      expect((await acceptOffer(id).expect(201)).body.offer.annualRateBps).toBe(2400);
      await http().post(`/applications/${id}/booking/prepare`).set(as(ops)).expect(201);
      const b = await confirm(id, randomUUID()).expect(201);
      expect(b.body.loanAccount.annualRateBps).toBe(2400);
    } finally {
      await h.ds.getRepository(LoanProduct).update({ id: product.id }, { annualRateBps: 2400 });
    }
  });

  it('regression: reconciliation flags a booked tenor that differs from the approval', async () => {
    const id = await prepared();
    await confirm(id, randomUUID()).expect(201);
    await h.ds.getRepository(LoanAccount).update({ applicationId: id }, { tenorMonths: 12 });
    const rec = await http().get(`/applications/${id}/reconciliation`).set(as(ops)).expect(200);
    expect(rec.body.allOk).toBe(false);
    expect(rec.body.checks.find((c: { check: string }) => c.check === 'Booked tenor equals approved tenor').ok).toBe(false);
  });

  describe('maker-checker and roles', () => {
    it('the user who prepared the booking cannot confirm it', async () => {
      const id = await prepared();
      const r = await confirm(id, randomUUID(), ops).expect(403);
      expect(r.body.message).toMatch(/Maker-checker/);
      expect(await accounts(id)).toBe(0);
    });
    it.each([['officer'], ['approver']])('%s cannot prepare or confirm a booking', async (who) => {
      const id = await autoApproved();
      const t = who === 'officer' ? officer : approver;
      await http().post(`/applications/${id}/booking/prepare`).set(as(t)).expect(403);
      await confirm(id, randomUUID(), t).expect(403);
    });
    it('operations cannot book a case that is not approved (it is not even visible)', async () => {
      const [a, p] = await Promise.all([h.applicant('Joel Reyes'), h.product()]);
      const { body } = await http().post('/applications').set(as(officer))
        .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(200_000), tenorMonths: 36, purpose: 'x', consent: true }).expect(201);
      await http().post(`/applications/${body.id}/submit`).set(as(officer)).expect(201);
      await http().post(`/applications/${body.id}/booking/prepare`).set(as(ops)).expect(404);
    });
    it('a case with no loan account returns 404 for its loan account', async () => {
      const id = await prepared();
      await http().get(`/applications/${id}/loan-account`).set(as(ops)).expect(404);
    });
    it('confirming before preparing is refused', async () => {
      const id = await autoApproved();
      await acceptOffer(id).expect(201);
      await confirm(id, randomUUID()).expect(409);
    });
  });

  describe('duplicate protection', () => {
    it('repeating a confirm with the same key returns the same loan, not a new one', async () => {
      const id = await prepared();
      const key = randomUUID();
      const first = await confirm(id, key).expect(201);
      const again = await confirm(id, key).expect(201);
      expect(again.body.replayed).toBe(true);
      expect(again.body.loanAccount.accountNumber).toBe(first.body.loanAccount.accountNumber);
      expect(await accounts(id)).toBe(1);
    });
    it('a different key after booking is refused with ALREADY_BOOKED', async () => {
      const id = await prepared();
      await confirm(id, randomUUID()).expect(201);
      const r = await confirm(id, randomUUID()).expect(409);
      expect(r.body.error).toBe('ALREADY_BOOKED');
      expect(await accounts(id)).toBe(1);
    });
    it('two confirms at the same moment with the same key create one loan', async () => {
      const id = await prepared();
      const key = randomUUID();
      const rs = await Promise.all([confirm(id, key), confirm(id, key)]);
      expect(rs.map((r) => r.status)).toEqual([201, 201]);
      expect(new Set(rs.map((r) => r.body.loanAccount.accountNumber)).size).toBe(1);
      expect(await accounts(id)).toBe(1);
    });
    it('two confirms at the same moment with different keys: one books, one is refused', async () => {
      const id = await prepared();
      const rs = await Promise.all([confirm(id, randomUUID()), confirm(id, randomUUID())]);
      expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await accounts(id)).toBe(1);
      expect(await h.ds.getRepository(SimCoreLoan).count({ where: { applicationId: id } })).toBe(1);
    });
    it('regression: a booking key reused on another case is refused with 409, not a 500 or the other case\'s loan', async () => {
      const a = await prepared();
      const b = await prepared();
      const key = randomUUID();
      const first = await confirm(a, key).expect(201);
      const r = await confirm(b, key).expect(409);
      expect(r.body.error).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(JSON.stringify(r.body)).not.toContain(first.body.loanAccount.accountNumber);
      expect(await accounts(b)).toBe(0);
      await confirm(b, randomUUID()).expect(201);
    });
    it('regression: a payout key reused on another case is refused with 409', async () => {
      const a = await prepared(); const b = await prepared();
      await confirm(a, randomUUID()).expect(201); await confirm(b, randomUUID()).expect(201);
      const key = randomUUID();
      await disburse(a, key).expect(201);
      expect((await disburse(b, key).expect(409)).body.error).toBe('IDEMPOTENCY_KEY_REUSED');
      expect((await disburse(b, randomUUID()).expect(201)).body.application.status).toBe('DISBURSED');
    });
    it('requires an Idempotency-Key', async () => {
      const id = await prepared();
      await http().post(`/applications/${id}/booking/confirm`).set(as(ops2)).expect(400);
      await confirm(id, 'short').expect(400);
    });
    it('repeating a disbursement with the same key pays out once; a different key is refused', async () => {
      const id = await prepared();
      await confirm(id, randomUUID()).expect(201);
      const key = randomUUID();
      await disburse(id, key).expect(201);
      expect((await disburse(id, key).expect(201)).body.replayed).toBe(true);
      expect((await disburse(id, randomUUID()).expect(409)).body.error).toBe('ALREADY_DISBURSED');
      const acc = await h.ds.getRepository(LoanAccount).findOneByOrFail({ applicationId: id });
      expect(await h.ds.getRepository(Disbursement).count({ where: { loanAccountId: acc.id } })).toBe(1);
    });
    it('cannot disburse before booking', async () => {
      const id = await prepared();
      await disburse(id, randomUUID()).expect(409);
    });
  });

  describe('failure and safe retry', () => {
    it('core outage: nothing is booked, the case stays pending, and a retry with the same key books it', async () => {
      const id = await prepared();
      const key = randomUUID();
      h.sim.set('core', 'outage');
      const r = await confirm(id, key).expect(503);
      expect(r.body.error).toBe('CORE_UNAVAILABLE');
      expect(await accounts(id)).toBe(0);
      const mid = await http().get(`/applications/${id}`).set(as(ops));
      expect(mid.body.application.status).toBe('BOOKING_PENDING');
      expect(mid.body.activity.at(-1)).toMatchObject({ action: 'BOOKING_FAILED', payload: { mode: 'outage' } });

      h.sim.set('core', 'ok');
      await confirm(id, key).expect(201);
      expect(await accounts(id)).toBe(1);
    });

    it('core timeout after booking (response lost): the retry finds the same core loan, no duplicate', async () => {
      const id = await prepared();
      const key = randomUUID();
      h.sim.set('core', 'timeout');
      await confirm(id, key).expect(503);
      const inCore = await h.ds.getRepository(SimCoreLoan).findOneByOrFail({ applicationId: id });
      expect(await accounts(id)).toBe(0);

      h.sim.set('core', 'ok');
      const ok = await confirm(id, key).expect(201);
      expect(ok.body.loanAccount.accountNumber).toBe(inCore.accountNumber);
      expect(await h.ds.getRepository(SimCoreLoan).count({ where: { applicationId: id } })).toBe(1);
      const acc = await h.ds.getRepository(LoanAccount).findOneByOrFail({ applicationId: id });
      expect(await h.ds.getRepository(ScheduleLine).count({ where: { loanAccount: { id: acc.id } } })).toBe(24);
    });

    it('regression: after a core timeout, a retry by another user with a NEW key books the same core loan', async () => {
      const id = await prepared();
      h.sim.set('core', 'timeout');
      await confirm(id, randomUUID()).expect(503);
      const inCore = await h.ds.getRepository(SimCoreLoan).findOneByOrFail({ applicationId: id });
      h.sim.set('core', 'ok');
      const ok = await confirm(id, randomUUID()).expect(201);
      expect(ok.body.loanAccount.accountNumber).toBe(inCore.accountNumber);
      expect(await h.ds.getRepository(SimCoreLoan).count({ where: { applicationId: id } })).toBe(1);
      expect(await accounts(id)).toBe(1);
    });

    it('payment timeout: the retry with the same key pays out exactly once', async () => {
      const id = await prepared();
      await confirm(id, randomUUID()).expect(201);
      const key = randomUUID();
      h.sim.set('disbursement', 'timeout');
      await disburse(id, key).expect(503);
      h.sim.set('disbursement', 'ok');
      await disburse(id, key).expect(201);
      const acc = await h.ds.getRepository(LoanAccount).findOneByOrFail({ applicationId: id });
      expect(await h.ds.getRepository(SimDisbursement).count({ where: { accountNumber: acc.accountNumber } })).toBe(1);
      expect(await h.ds.getRepository(Disbursement).count({ where: { loanAccountId: acc.id } })).toBe(1);
    });
  });
});
