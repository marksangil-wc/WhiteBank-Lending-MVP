import request from 'supertest';
import { LoanProduct } from '../entities';
import { bootHarness, Harness, PHP } from '../test/harness';

describe('Customer mobile app API (integration)', () => {
  let h: Harness;
  let officer: string, ops: string, ops2: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  let n = 0;
  const register = (over: Record<string, unknown> = {}) => http().post('/customer/register').send({
    email: `borrower${++n}@example.test`, password: 'S3cure-pass', fullName: 'Ana Dela Cruz', dateOfBirth: '1990-02-01',
    monthlyIncomeCentavos: PHP(90_000), employer: 'Harbor Foods', employmentMonths: 48, ...over,
  });
  const productId = async (t: string, code = 'PL-STD') =>
    (await http().get('/customer/products').set(as(t)).expect(200)).body.find((p: { code: string }) => p.code === code)?.id as string | undefined;
  /** Runs the simulated eKYC flow: start, follow the redirect the provider would send, read the outcome. */
  const verify = async (t: string) => {
    const start = await http().post('/customer/ekyc').set(as(t)).expect(201);
    const url = new URL(start.body.verificationUrl);
    await http().get(url.pathname + url.search).expect(200);
    return (await http().get(`/customer/ekyc/${start.body.id}`).set(as(t)).expect(200)).body;
  };
  const apply = (t: string, body: Record<string, unknown>) => http().post('/customer/applications').set(as(t)).send({ tenorMonths: 24, purpose: 'Kitchen renovation', consent: true, ...body });

  beforeAll(async () => {
    h = await bootHarness();
    [officer, ops, ops2] = await Promise.all(['officer', 'ops', 'ops2'].map((u) => h.token(`${u}@whitebank.test`)));
  });
  afterAll(() => h?.close());

  it('registers, signs in case-insensitively, refuses a wrong password and a taken email', async () => {
    const r = await register({ email: 'Mixed.Case@Example.test' }).expect(201);
    expect(r.body.customer).toMatchObject({ email: 'mixed.case@example.test', fullName: 'Ana Dela Cruz' });
    expect(r.body.customer.passwordHash).toBeUndefined();
    await http().post('/customer/sign-in').send({ email: 'MIXED.case@example.test', password: 'S3cure-pass' }).expect(201);
    const bad = await http().post('/customer/sign-in').send({ email: 'mixed.case@example.test', password: 'nope-nope' }).expect(401);
    expect(bad.body.message).toBe('Email or password is incorrect');
    await http().post('/customer/sign-in').send({ email: 'nobody@example.test', password: 'nope-nope' }).expect(401);
    await register({ email: 'mixed.case@example.test' }).expect(409);
  });

  it('validates sign-up fields', async () => {
    await register({ password: 'short' }).expect(400);
    await register({ dateOfBirth: '2999-01-01' }).expect(400);
    await register({ monthlyIncomeCentavos: '-5' }).expect(400);
    await register({ demoProfile: 'made-up' }).expect(400);
  });

  it('keeps customer and staff sessions apart', async () => {
    const customer = (await register().expect(201)).body.token;
    await http().get('/applications').set(as(customer)).expect(401);
    await http().get('/customer/me').set(as(officer)).expect(401);
    await http().get('/customer/me').expect(401);
    const me = await http().get('/customer/me').set(as(customer)).expect(200);
    expect(me.body).toMatchObject({ fullName: 'Ana Dela Cruz', employer: 'Harbor Foods', monthlyIncomeCentavos: PHP(90_000) });
  });

  it('offers only unsecured products and enforces product limits and consent', async () => {
    const t = (await register().expect(201)).body.token;
    const products = (await http().get('/customer/products').set(as(t)).expect(200)).body as Array<{ code: string }>;
    expect(products.map((p) => p.code)).toEqual(['PL-STD']);
    const pl = await productId(t);
    await apply(t, { productId: pl, amountCentavos: PHP(5_000) }).expect(400);
    await apply(t, { productId: pl, amountCentavos: PHP(100_000), consent: false }).expect(400);
    const home = await h.ds.getRepository(LoanProduct).findOneByOrFail({ code: 'HL-STD' });
    await apply(t, { productId: home.id, amountCentavos: PHP(1_000_000) }).expect(400);
  });

  it('a request lands as a consented MOBILE draft for loan officers, and only its owner can see it', async () => {
    const t = (await register({ fullName: 'Rico Bautista' }).expect(201)).body.token;
    await verify(t);
    const r = await apply(t, { productId: await productId(t), amountCentavos: PHP(150_000) }).expect(201);
    expect(r.body).toMatchObject({ status: 'DRAFT', stage: 'RECEIVED', stageLabel: 'Received', productName: 'Personal Loan', offer: null, disbursement: null });
    expect(r.body.steps[0]).toEqual({ key: 'RECEIVED', label: 'Request received', state: 'current' });
    expect(JSON.stringify(r.body)).not.toMatch(/score|ruleResults|reasonCodes|actorLabel/);

    const staff = await http().get(`/applications/${r.body.id}`).set(as(officer)).expect(200);
    expect(staff.body.application).toMatchObject({ channel: 'MOBILE', consentVersion: 'consent-v1', status: 'DRAFT' });
    expect(staff.body.activity[0]).toMatchObject({ action: 'APPLICATION_CREATED', actorId: null, actorLabel: 'Rico Bautista (borrower, customer app)' });

    await apply(t, { productId: await productId(t), amountCentavos: PHP(80_000) }).expect(409);

    const other = (await register().expect(201)).body.token;
    await http().get(`/customer/applications/${r.body.id}`).set(as(other)).expect(404);
    expect((await http().get('/customer/applications').set(as(other)).expect(200)).body).toEqual([]);
    expect((await http().get('/customer/applications').set(as(t)).expect(200)).body.map((a: { id: string }) => a.id)).toEqual([r.body.id]);
  });

  it('follows the case through staff processing to disbursement', async () => {
    const t = (await register({ fullName: 'Grace Tan', demoProfile: 'prime' }).expect(201)).body.token;
    await verify(t);
    expect((await http().get('/customer/wallet').set(as(t)).expect(200)).body).toMatchObject({ availableBalanceCentavos: '0', transactions: [] });
    const { body: req } = await apply(t, { productId: await productId(t), amountCentavos: PHP(120_000) }).expect(201);
    const id = req.id as string;
    const view = async () => (await http().get(`/customer/applications/${id}`).set(as(t)).expect(200)).body;

    await http().post(`/applications/${id}/submit`).set(as(officer)).expect(201);
    expect(await view()).toMatchObject({ status: 'AUTO_APPROVED', stage: 'APPROVED' });

    await http().post(`/applications/${id}/offer/accept`).set(as(officer)).expect(201);
    const signed = await view();
    expect(signed.stage).toBe('OFFER_SIGNED');
    expect(signed.offer).toMatchObject({ principalCentavos: PHP(120_000), tenorMonths: 24 });

    await http().post(`/applications/${id}/booking/prepare`).set(as(ops)).expect(201);
    await http().post(`/applications/${id}/booking/confirm`).set(as(ops2)).set('Idempotency-Key', `book-${id}`).expect(201);
    const booked = await view();
    expect(booked.stage).toBe('PREPARING_LOAN');
    expect(booked.loanAccount.accountNumber).toMatch(/^SIM-LN-/);
    expect(booked.disbursement).toBeNull();

    await http().post(`/applications/${id}/disburse`).set(as(ops2)).set('Idempotency-Key', `pay-${id}`).expect(201);
    const done = await view();
    expect(done).toMatchObject({ status: 'DISBURSED', stage: 'DISBURSED' });
    expect(done.steps.every((s: { state: string }) => s.state === 'done')).toBe(true);
    expect(done.disbursement).toMatchObject({ amountCentavos: PHP(120_000) });
    expect(done.disbursement.destination).toMatch(/^•••• /);
    expect(done.timeline.map((e: { stage: string }) => e.stage)).toEqual(['RECEIVED', 'CHECKING', 'APPROVED', 'OFFER_SIGNED', 'PREPARING_LOAN', 'DISBURSED']);

    // The payout lands in the borrower's WhiteBank savings account, which the app shows as their wallet.
    const wallet = (await http().get('/customer/wallet').set(as(t)).expect(200)).body;
    expect(wallet).toMatchObject({ accountName: 'WhiteBank Savings', availableBalanceCentavos: PHP(120_000) });
    expect(wallet.transactions).toEqual([expect.objectContaining({ type: 'LOAN_DISBURSEMENT', amountCentavos: PHP(120_000), reference: done.disbursement.reference })]);
    expect(wallet.accountNumber.slice(-4)).toBe(done.disbursement.destination.slice(-4));

    // Finished, so the borrower may request again.
    await apply(t, { productId: await productId(t), amountCentavos: PHP(50_000) }).expect(201);
  });

  describe('identity verification (simulated eKYC)', () => {
    it('refuses a loan request until the borrower has passed an identity check', async () => {
      const t = (await register().expect(201)).body.token;
      const r = await apply(t, { productId: await productId(t), amountCentavos: PHP(100_000) }).expect(409);
      expect(r.body.message).toBe('Verify your identity before requesting a loan');
      expect(await http().get('/customer/ekyc/latest').set(as(t)).expect(200)).toHaveProperty('body', {});
      const check = await verify(t);
      expect(check).toMatchObject({ status: 'PASSED', provider: 'SIMULATED_EKYC', documentPassed: true, attempts: 1 });
      expect(JSON.stringify(check)).not.toMatch(/bizToken|Base64/);
      expect((await http().get('/customer/ekyc/latest').set(as(t)).expect(200)).body.id).toBe(check.id);
      await apply(t, { productId: await productId(t), amountCentavos: PHP(100_000) }).expect(201);
    });

    it('records a failed check, which does not unlock a request', async () => {
      const t = (await register({ demoProfile: 'sanctions-hit' }).expect(201)).body.token;
      expect(await verify(t)).toMatchObject({ status: 'FAILED', message: 'Face did not match the ID document' });
      await apply(t, { productId: await productId(t), amountCentavos: PHP(100_000) }).expect(409);
    });

    it('reports an unavailable provider as 503 and keeps nothing', async () => {
      const t = (await register().expect(201)).body.token;
      h.sim.set('ekyc', 'outage');
      try {
        const r = await http().post('/customer/ekyc').set(as(t)).expect(503);
        expect(r.body.message).toMatch(/Identity verification is unavailable/);
      } finally { h.sim.set('ekyc', 'ok'); }
      expect((await http().get('/customer/ekyc/latest').set(as(t)).expect(200)).body).toEqual({});
    });

    it('keeps checks private to the borrower; the redirect page echoes nothing', async () => {
      const t = (await register().expect(201)).body.token;
      const mine = await verify(t);
      const other = (await register().expect(201)).body.token;
      await http().get(`/customer/ekyc/${mine.id}`).set(as(other)).expect(404);
      const bad = await http().get('/customer/ekyc/complete?token=%3Cscript%3Ealert(1)%3C%2Fscript%3E').expect(200);
      expect(bad.text).toContain('Verification link not recognised');
      expect(bad.text).not.toContain('<script>');
    });

    it('shows staff the identity checks of a case they can see, and hides them otherwise', async () => {
      const t = (await register({ fullName: 'Nina Cruz' }).expect(201)).body.token;
      await verify(t);
      const { body: req } = await apply(t, { productId: await productId(t), amountCentavos: PHP(90_000) }).expect(201);
      const checks = (await http().get(`/applications/${req.id}/identity-checks`).set(as(officer)).expect(200)).body;
      expect(checks).toEqual([expect.objectContaining({ status: 'PASSED', provider: 'SIMULATED_EKYC', similarity: 92.5 })]);
      await http().get(`/applications/${req.id}/identity-checks`).set(as(ops)).expect(404); // a draft isn't visible to operations
      await http().get(`/applications/${req.id}/identity-checks`).set(as(t)).expect(401);
    });
  });
});
