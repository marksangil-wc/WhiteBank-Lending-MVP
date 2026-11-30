import { randomUUID } from 'crypto';
import request from 'supertest';
import type { ServicingSnapshot } from '@whitebank/contracts';
import { ActivityEvent, Application, BookingRequest, DecisionRecord, Disbursement, Offer, User } from '../entities';
import { seed } from '../db/seed';
import { TERESA } from '../db/seeds/collections';
import { CollectionCase, SimServicingRestructure } from '../entities/modules/collections';
import { bootHarness, Harness, PHP } from '../test/harness';
import { CollectionsClock } from './clock';
import { CollectionsService } from './collections.service';

function plusDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

describe('Collections F7 (integration)', () => {
  let h: Harness;
  let officer: string, approver: string, senior: string, ops: string, ops2: string, collector: string, branch: string, risk: string;
  let clockNow: Date;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const setClock = (iso: string) => { clockNow = new Date(iso); };

  beforeAll(async () => {
    h = await bootHarness();
    [officer, approver, senior, ops, ops2, collector, branch, risk] = await Promise.all([
      'officer', 'approver', 'senior.approver', 'ops', 'ops2', 'collector', 'branch', 'risk',
    ].map((u) => h.token(`${u}@whitebank.test`)));
    jest.spyOn(h.app.get(CollectionsClock), 'now').mockImplementation(() => clockNow);
  });
  beforeEach(() => setClock('2026-11-30T02:00:00Z')); // 10:00 in Manila
  afterEach(() => { (['servicing', 'reminders'] as const).forEach((p) => h?.sim.set(p, 'ok')); });
  afterAll(() => h?.close());

  describe("Teresa's seeded loan (WB-F7TERESA)", () => {
    const teresa = () => h.ds.getRepository(Application).findOneByOrFail({ reference: TERESA.reference });

    it('has a full history, so its offer, loan account and reconciliation all load', async () => {
      const { id } = await teresa();
      const offer = await http().get(`/applications/${id}/offer`).set(as(ops)).expect(200);
      expect(offer.body).toMatchObject({ signed: true, offer: { principalCentavos: TERESA.principalCentavos.toString(), tenorMonths: TERESA.tenorMonths } });
      const loan = await http().get(`/applications/${id}/loan-account`).set(as(ops)).expect(200);
      expect(loan.body.schedule).toHaveLength(TERESA.tenorMonths);
      expect(loan.body.disbursement).toMatchObject({ amountCentavos: TERESA.principalCentavos.toString() });
      const rec = await http().get(`/applications/${id}/reconciliation`).set(as(ops)).expect(200);
      expect(rec.body.checks.filter((c: { ok: boolean }) => !c.ok)).toEqual([]);
      expect(rec.body.allOk).toBe(true);
      const decisions = await h.ds.getRepository(DecisionRecord).find({ where: { application: { id } } });
      const re = await http().get(`/applications/${id}/decisions/${decisions[0].id}/reproduce`).set(as(officer)).expect(200);
      expect(re.body.reproducible).toBe(true);
    });

    it('backfills the history on an older database that has only the loan, and re-running adds nothing', async () => {
      const { id } = await teresa();
      const account = await h.ds.query('SELECT id FROM loan_accounts WHERE "applicationId" = $1', [id]);
      await h.ds.getRepository(Disbursement).delete({ loanAccountId: account[0].id });
      await h.ds.getRepository(BookingRequest).delete({ applicationId: id });
      await h.ds.getRepository(Offer).delete({ applicationId: id });
      await h.ds.getRepository(DecisionRecord).delete({ application: { id } });
      await seed(h.ds);
      await seed(h.ds);
      expect(await h.ds.getRepository(DecisionRecord).count({ where: { application: { id } } })).toBe(1);
      expect(await h.ds.getRepository(Offer).count({ where: { applicationId: id } })).toBe(1);
      expect(await h.ds.getRepository(BookingRequest).count({ where: { applicationId: id } })).toBe(1);
      expect(await h.ds.getRepository(Disbursement).count({ where: { loanAccountId: account[0].id } })).toBe(1);
      const rec = await http().get(`/applications/${id}/reconciliation`).set(as(ops)).expect(200);
      expect(rec.body.allOk).toBe(true);
    });

    it('reports a missing decision as a failed check instead of a server error', async () => {
      const { id } = await teresa();
      await h.ds.getRepository(DecisionRecord).delete({ application: { id } });
      const rec = await http().get(`/applications/${id}/reconciliation`).set(as(ops)).expect(200);
      expect(rec.body.allOk).toBe(false);
      expect(rec.body.checks).toEqual(expect.arrayContaining([
        expect.objectContaining({ check: 'Decision record exists', ok: false }),
        expect.objectContaining({ check: 'Booked rate equals the rate the decision used', ok: false, detail: 'no decided rate' }),
      ]));
      await seed(h.ds);
    });
  });

  const run = () => http().post('/collections/run-delinquency').set(as(ops));
  const setAsOf = (asOf: string) => http().put('/collections/demo/as-of').set(as(ops)).send({ asOf }).expect(200);
  const caseFor = (accountNumber: string) => h.ds.getRepository(CollectionCase).findOneByOrFail({ accountNumber });
  const act = (id: string, body: object, t = collector) => http().post(`/collections/cases/${id}/actions`).set(as(t)).send(body);

  /** Books a fresh loan through the real F1 path and marks its first instalments missed. */
  async function bookedLoan(missed: number[] = [1]) {
    const [a, p] = await Promise.all([h.applicant('Maria Santos'), h.product()]);
    const { body } = await http().post('/applications').set(as(officer))
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(60_000), tenorMonths: 12, purpose: 'Repairs', consent: true }).expect(201);
    await http().post(`/applications/${body.id}/submit`).set(as(officer)).expect(201);
    await http().post(`/applications/${body.id}/offer/accept`).set(as(officer)).expect(201);
    await http().post(`/applications/${body.id}/booking/prepare`).set(as(ops)).expect(201);
    const b = await http().post(`/applications/${body.id}/booking/confirm`).set(as(ops2)).set('Idempotency-Key', randomUUID()).expect(201);
    const accountNumber: string = b.body.loanAccount.accountNumber;
    const snap: ServicingSnapshot = (await http().post(`/collections/demo/loans/${accountNumber}/missed`).set(as(ops)).send({ seqs: missed }).expect(201)).body;
    return { applicationId: body.id as string, accountNumber, firstDue: snap.lines[0].dueDate };
  }

  it('F7: Teresa is 34 DPD → reminders → call and promise to pay → restructure approved and rebooked exactly once', async () => {
    const summary = await run().expect(201);
    expect(summary.body.asOf).toBe('2026-11-30');
    const queue = await http().get('/collections/cases').set(as(collector)).expect(200);
    const teresa = queue.body.find((c: { borrowerName: string }) => c.borrowerName === 'Teresa Villanueva');
    expect(teresa).toMatchObject({ status: 'OPEN', dpd: 34, bucket: '31-60', nextAction: 'Call borrower' });

    const rem = await http().post('/collections/run-reminders').set(as(collector)).expect(201);
    expect(rem.body.sent).toBeGreaterThanOrEqual(2);
    const again = await http().post('/collections/run-reminders').set(as(collector)).expect(201);
    expect(again.body.sent).toBe(0);

    await act(teresa.id, { type: 'CALL', outcome: 'REACHED' }).expect(201);
    const ptp = await act(teresa.id, { type: 'PROMISE_TO_PAY', amountCentavos: '500000', promiseDate: '2026-12-05' }).expect(201);
    expect(ptp.body.promiseAmountCentavos).toBe('500000');

    const detail = await http().get(`/collections/cases/${teresa.id}`).set(as(collector)).expect(200);
    expect(detail.body.reminders.map((r: { channel: string }) => r.channel).sort()).toEqual(['EMAIL', 'SMS']);
    const owed = BigInt(detail.body.totals.outstandingPrincipalCentavos);

    const prop = await http().post(`/collections/cases/${teresa.id}/restructure`).set(as(collector)).send({ tenorMonths: 36, reason: 'Reduced income; can pay a lower instalment' }).expect(201);
    expect(prop.body.proposal.principalCentavos).toBe(owed.toString());
    expect(prop.body.preview.lines).toHaveLength(36);

    const key = randomUUID();
    const approve = (k: string) => http().post(`/collections/cases/${teresa.id}/restructure/${prop.body.proposal.id}/approve`).set(as(approver)).set('Idempotency-Key', k);
    const ok = await approve(key).expect(201);
    expect(ok.body).toMatchObject({ replayed: false, proposal: { status: 'BOOKED', generation: 2 }, case: { status: 'RESTRUCTURED', dpd: 0 } });
    const sched = ok.body.proposal.newSchedule as Array<{ principalCentavos: string }>;
    expect(sched.reduce((a, l) => a + BigInt(l.principalCentavos), 0n)).toBe(owed);
    expect((await approve(key).expect(201)).body.replayed).toBe(true);
    expect((await approve(randomUUID()).expect(409)).body.error).toBe('ALREADY_RESTRUCTURED');

    // Old schedule: paid principal + restructured principal = original principal, to the centavo.
    const after = await http().get(`/collections/cases/${teresa.id}`).set(as(collector)).expect(200);
    const lines = after.body.servicing.lines as Array<{ principalCentavos: string; status: string }>;
    const gen1 = lines.slice(0, 24);
    const paidPrincipal = gen1.filter((l) => l.status === 'PAID').reduce((a, l) => a + BigInt(l.principalCentavos), 0n);
    expect(paidPrincipal + owed).toBe(BigInt(after.body.loan.principalCentavos));
    expect(gen1.filter((l) => l.status === 'CLOSED')).toHaveLength(20);
    expect(after.body.totals.dpd).toBe(0);

    await run().expect(201);
    expect((await caseFor('SIM-LN-F7000001')).status).toBe('RESTRUCTURED');
    const actions = (await h.ds.getRepository(ActivityEvent).find({ where: { applicationId: teresa.applicationId } })).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['COLLECTION_CASE_OPENED', 'COLLECTION_REMINDER_SENT', 'COLLECTION_CALL_LOGGED', 'COLLECTION_PROMISE_TO_PAY_LOGGED', 'COLLECTION_RESTRUCTURE_PROPOSED', 'COLLECTION_RESTRUCTURE_APPROVED', 'COLLECTION_LOAN_REBOOKED']));
  });

  it('job buckets DPD at 0, 1, 30, 31, 60, 61, 90 and 91 days, and cures a paid-up loan', async () => {
    const loan = await bookedLoan([1]);
    for (const [dpd, bucket] of [[0, null], [1, '1-30'], [30, '1-30'], [31, '31-60'], [60, '31-60'], [61, '61-90'], [90, '61-90'], [91, '90+']] as const) {
      const d = new Date(`${loan.firstDue}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + dpd);
      await setAsOf(d.toISOString().slice(0, 10));
      await h.app.get(CollectionsService).runDelinquency();
      if (dpd === 0) { expect(await h.ds.getRepository(CollectionCase).countBy({ accountNumber: loan.accountNumber })).toBe(0); continue; }
      expect(await caseFor(loan.accountNumber)).toMatchObject({ dpd, bucket, status: 'OPEN' });
    }
    const snap = (await http().get(`/collections/demo/loans/${loan.accountNumber}`).set(as(ops)).expect(200)).body as ServicingSnapshot;
    const arrears = snap.lines.filter((l) => l.status === 'MISSED').reduce((a, l) => a + BigInt(l.totalCentavos) - BigInt(l.paidCentavos), 0n);
    await http().post(`/collections/demo/loans/${loan.accountNumber}/payments`).set(as(ops)).send({ amountCentavos: (arrears + 1n).toString() }).expect(400);
    await http().post(`/collections/demo/loans/${loan.accountNumber}/payments`).set(as(ops)).send({ amountCentavos: arrears.toString() }).expect(201);
    await run().expect(201);
    expect(await caseFor(loan.accountNumber)).toMatchObject({ dpd: 0, bucket: null, status: 'CURED' });
    await setAsOf('2026-11-30');
  });

  describe('on an open case', () => {
    let caseId: string;
    let loan: { accountNumber: string; firstDue: string };
    beforeAll(async () => {
      loan = await bookedLoan([1, 2]);
      await setAsOf(plusDays(loan.firstDue, 36));
      await run().expect(201);
      caseId = (await caseFor(loan.accountNumber)).id;
    });
    afterAll(() => setAsOf('2026-11-30'));

    it('allows calls only 08:00–20:00 Manila', async () => {
      setClock('2026-11-30T12:00:00Z'); // 20:00 Manila
      expect((await act(caseId, { type: 'CALL', outcome: 'NO_ANSWER' }).expect(409)).body.error).toBe('CONTACT_HOURS');
      setClock('2026-11-29T23:59:00Z'); // 07:59 Manila
      await act(caseId, { type: 'CALL', outcome: 'NO_ANSWER' }).expect(409);
      setClock('2026-11-30T00:00:00Z'); // 08:00 Manila
      await act(caseId, { type: 'CALL', outcome: 'NO_ANSWER' }).expect(201);
      setClock('2026-11-30T13:00:00Z'); // 21:00 Manila
      expect((await http().post('/collections/run-reminders').set(as(ops)).expect(409)).body.error).toBe('CONTACT_HOURS');
    });

    it('caps calls at 3 per borrower per Manila day, including concurrent attempts', async () => {
      setClock('2026-12-02T03:00:00Z');
      const results = await Promise.all([1, 2, 3, 4, 5].map(() => act(caseId, { type: 'CALL', outcome: 'NO_ANSWER' })));
      expect(results.filter((r) => r.status === 201)).toHaveLength(3);
      expect(results.filter((r) => r.status === 409).every((r) => r.body.error === 'CONTACT_LIMIT')).toBe(true);
      setClock('2026-12-03T03:00:00Z');
      await act(caseId, { type: 'CALL', outcome: 'REACHED' }).expect(201);
    });

    it('validates a promise to pay', async () => {
      const c = await caseFor(loan.accountNumber);
      const over = (BigInt(c.overdueCentavos) + 1n).toString();
      await act(caseId, { type: 'PROMISE_TO_PAY', amountCentavos: over, promiseDate: '2026-12-10' }).expect(400);
      await act(caseId, { type: 'PROMISE_TO_PAY', amountCentavos: '10000', promiseDate: '2026-11-29' }).expect(400);
      await act(caseId, { type: 'PROMISE_TO_PAY', amountCentavos: '10000', promiseDate: '2027-01-15' }).expect(400);
      await act(caseId, { type: 'PROMISE_TO_PAY', amountCentavos: '100.50', promiseDate: '2026-12-10' }).expect(400);
      await act(caseId, { type: 'PROMISE_TO_PAY', amountCentavos: '0', promiseDate: '2026-12-10' }).expect(400);
      await act(caseId, { type: 'PROMISE_TO_PAY', promiseDate: '2026-12-10' }).expect(400);
      await act(caseId, { type: 'PROMISE_TO_PAY', amountCentavos: '10000', promiseDate: '2026-12-30' }).expect(201);
      await act(caseId, { type: 'NOTE', note: 'Borrower asked for a callback after payday' }).expect(201);
    });

    it('logs failed reminders and retries them once the gateway is back', async () => {
      h.sim.set('reminders', 'outage');
      const r1 = await http().post('/collections/run-reminders').set(as(ops)).expect(201);
      expect(r1.body.failed).toBeGreaterThan(0);
      h.sim.set('reminders', 'ok');
      const r2 = await http().post('/collections/run-reminders').set(as(ops)).expect(201);
      expect(r2.body.sent).toBe(r1.body.failed);
      const d = await http().get(`/collections/cases/${caseId}`).set(as(collector)).expect(200);
      expect(d.body.reminders.every((x: { status: string; attempts: number }) => x.status === 'SENT' && x.attempts === 2)).toBe(true);
    });

    it('restructure: maker-checker, authority and a servicing timeout that a retry resolves once', async () => {
      await http().post(`/collections/cases/${caseId}/restructure`).set(as(approver)).send({ tenorMonths: 12, reason: 'x y z' }).expect(403);
      await http().post(`/collections/cases/${caseId}/restructure`).set(as(officer)).send({ tenorMonths: 12, annualRateBps: 9999, reason: 'Rate up' }).expect(400);
      await http().post(`/collections/cases/${caseId}/restructure`).set(as(officer)).send({ tenorMonths: 2, reason: 'Too short' }).expect(400);
      const p = (await http().post(`/collections/cases/${caseId}/restructure`).set(as(officer)).send({ tenorMonths: 18, annualRateBps: 1800, reason: 'Hardship' }).expect(201)).body.proposal;
      await http().post(`/collections/cases/${caseId}/restructure`).set(as(collector)).send({ tenorMonths: 12, reason: 'Second one' }).expect(409);
      const url = `/collections/cases/${caseId}/restructure/${p.id}/approve`;
      await http().post(url).set(as(collector)).set('Idempotency-Key', randomUUID()).expect(403);
      await http().post(url).set(as(approver)).expect(400); // no key

      // Maker-checker inside the service: the proposer is promoted to approver and still cannot approve.
      const users = h.ds.getRepository(User);
      const off = await users.findOneByOrFail({ email: 'officer@whitebank.test' });
      await users.update({ id: off.id }, { role: 'APPROVER', authorityLimitCentavos: PHP(500_000) });
      try {
        await http().post(url).set(as(officer)).set('Idempotency-Key', randomUUID()).expect(403);
      } finally { await users.update({ id: off.id }, { role: 'LOAN_OFFICER', authorityLimitCentavos: null }); }

      const appr = await users.findOneByOrFail({ email: 'approver@whitebank.test' });
      await users.update({ id: appr.id }, { authorityLimitCentavos: '100' });
      try {
        expect((await http().post(url).set(as(approver)).set('Idempotency-Key', randomUUID()).expect(403)).body.error).toBe('ABOVE_AUTHORITY');
      } finally { await users.update({ id: appr.id }, { authorityLimitCentavos: PHP(150_000) }); }

      const key = randomUUID();
      h.sim.set('servicing', 'outage');
      expect((await http().post(url).set(as(approver)).set('Idempotency-Key', key).expect(503)).body.error).toBe('SERVICING_UNAVAILABLE');
      h.sim.set('servicing', 'timeout');
      await http().post(url).set(as(approver)).set('Idempotency-Key', key).expect(503);
      expect(await h.ds.getRepository(SimServicingRestructure).countBy({ accountNumber: loan.accountNumber })).toBe(1); // applied in the core, reply lost
      h.sim.set('servicing', 'ok');
      const [a, b] = await Promise.all([1, 2].map(() => http().post(url).set(as(approver)).set('Idempotency-Key', key)));
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(await h.ds.getRepository(SimServicingRestructure).countBy({ accountNumber: loan.accountNumber })).toBe(1);
      const lines = (await http().get(`/collections/demo/loans/${loan.accountNumber}`).set(as(ops))).body.lines as Array<{ status: string }>;
      expect(lines.filter((l) => l.status !== 'CLOSED' && l.status !== 'PAID')).toHaveLength(18);
    });
  });

  it('write-off: eligibility, maker-checker, authority, recoveries', async () => {
    const loan = await bookedLoan([1, 2, 3, 4]);
    const asOf = new Date(`${loan.firstDue}T00:00:00Z`);
    asOf.setUTCDate(asOf.getUTCDate() + 60);
    await setAsOf(asOf.toISOString().slice(0, 10));
    await run().expect(201);
    const id = (await caseFor(loan.accountNumber)).id;
    expect((await http().post(`/collections/cases/${id}/write-off`).set(as(collector)).send({ reason: 'Unreachable' }).expect(409)).body.error).toBe('NOT_ELIGIBLE');
    asOf.setUTCDate(asOf.getUTCDate() + 31); // 91 DPD
    await setAsOf(asOf.toISOString().slice(0, 10));
    await run().expect(201);
    await http().post(`/collections/cases/${id}/write-off`).set(as(officer)).send({ reason: 'x y z' }).expect(403);
    const w = (await http().post(`/collections/cases/${id}/write-off`).set(as(collector)).send({ reason: 'Borrower abroad, no contact for 90 days' }).expect(201)).body;
    expect(BigInt(w.amountCentavos)).toBeGreaterThan(0n);
    await http().post(`/collections/cases/${id}/write-off/approve`).set(as(collector)).expect(403);

    const users = h.ds.getRepository(User);
    const appr = await users.findOneByOrFail({ email: 'approver@whitebank.test' });
    await users.update({ id: appr.id }, { authorityLimitCentavos: '100' });
    try {
      expect((await http().post(`/collections/cases/${id}/write-off/approve`).set(as(approver)).expect(403)).body.error).toBe('ABOVE_AUTHORITY');
    } finally { await users.update({ id: appr.id }, { authorityLimitCentavos: PHP(150_000) }); }

    await http().post(`/collections/cases/${id}/write-off/recoveries`).set(as(collector)).set('Idempotency-Key', randomUUID()).send({ amountCentavos: '100', receivedOn: '2026-11-30' }).expect(409);
    const ok = await http().post(`/collections/cases/${id}/write-off/approve`).set(as(senior)).expect(201);
    expect(ok.body.case.status).toBe('WRITTEN_OFF');
    await http().post(`/collections/cases/${id}/write-off/approve`).set(as(senior)).expect(409);

    const key = randomUUID();
    const rec = (k: string, amt: string, receivedOn = '2026-11-30') => http().post(`/collections/cases/${id}/write-off/recoveries`).set(as(collector)).set('Idempotency-Key', k).send({ amountCentavos: amt, receivedOn });
    expect((await rec(key, '500000').expect(201)).body.replayed).toBe(false);
    expect((await rec(key, '500000').expect(201)).body.replayed).toBe(true);
    // regression: the same key with a different amount is refused, not silently replayed
    expect((await rec(key, '600000').expect(409)).body.error).toBe('IDEMPOTENCY_KEY_MISMATCH');
    await rec(randomUUID(), '1000', '2099-01-01').expect(400);
    await rec(randomUUID(), w.amountCentavos).expect(400); // would exceed the written-off amount
    await run().expect(201);
    expect((await caseFor(loan.accountNumber)).status).toBe('WRITTEN_OFF');
    await setAsOf('2026-11-30');
  });

  it('regression: write-off and restructure are exclusive, and a stale write-off is closed instead of approved', async () => {
    const loan = await bookedLoan([1, 2, 3, 4]);
    await setAsOf(plusDays(loan.firstDue, 91));
    await run().expect(201);
    const id = (await caseFor(loan.accountNumber)).id;
    await http().post(`/collections/cases/${id}/write-off`).set(as(collector)).send({ reason: 'No contact for 90 days' }).expect(201);
    const blocked = await http().post(`/collections/cases/${id}/restructure`).set(as(collector)).send({ tenorMonths: 24, reason: 'Try a longer term' }).expect(409);
    expect(blocked.body.error).toBe('WRITE_OFF_PENDING');

    // The loan changes after the recommendation: a payment big enough to clear the arrears interest also pays
    // down principal (payments go to interest first), so the recommended figure no longer holds.
    await http().post(`/collections/demo/loans/${loan.accountNumber}/payments`).set(as(ops)).send({ amountCentavos: '1000000' }).expect(201);
    const r = await http().post(`/collections/cases/${id}/write-off/approve`).set(as(senior)).expect(201);
    expect(r.body).toMatchObject({ stale: true, writeOff: { status: 'REJECTED' }, case: { status: 'OPEN' } });

    // With no write-off pending, a restructure can be proposed — and then a write-off can't.
    await http().post(`/collections/cases/${id}/restructure`).set(as(collector)).send({ tenorMonths: 24, reason: 'Longer term' }).expect(201);
    const wo = await http().post(`/collections/cases/${id}/write-off`).set(as(collector)).send({ reason: 'Changed mind' }).expect(409);
    expect(wo.body.error).toBe('RESTRUCTURE_PENDING');
    await setAsOf('2026-11-30');
  });

  it('regression: the servicing demo loan list loads (it returned 500)', async () => {
    await bookedLoan([1]);
    const r = await http().get('/collections/demo/loans').set(as(ops)).expect(200);
    expect(r.body.loans.length).toBeGreaterThan(0);
    expect(r.body.loans[0]).toMatchObject({ accountNumber: expect.stringMatching(/^SIM-LN-/), borrowerName: expect.any(String) });
  });

  it('regression: more missed instalments refresh a pending write-off instead of superseding it', async () => {
    const loan = await bookedLoan([1, 2, 3, 4]);
    await setAsOf(plusDays(loan.firstDue, 91));
    await run().expect(201);
    const id = (await caseFor(loan.accountNumber)).id;
    const w = (await http().post(`/collections/cases/${id}/write-off`).set(as(collector)).send({ reason: 'No contact for 90 days' }).expect(201)).body;
    // The next instalment falls due and is missed: arrears interest grows, principal doesn't change.
    await http().post(`/collections/demo/loans/${loan.accountNumber}/missed`).set(as(ops)).send({ seqs: [5] }).expect(201);
    await setAsOf(plusDays(loan.firstDue, 125));
    const ok = await http().post(`/collections/cases/${id}/write-off/approve`).set(as(senior)).expect(201);
    expect(ok.body.stale).toBeUndefined();
    expect(ok.body.case.status).toBe('WRITTEN_OFF');
    expect(BigInt(ok.body.writeOff.amountCentavos)).toBeGreaterThan(BigInt(w.amountCentavos));
    await setAsOf('2026-11-30');
  });

  it('regression: real calendar dates, a restructure rate floor, and a paged, allow-listed case list', async () => {
    const loan = await bookedLoan([1]);
    await setAsOf(plusDays(loan.firstDue, 10));
    await run().expect(201);
    const id = (await caseFor(loan.accountNumber)).id;
    await act(id, { type: 'PROMISE_TO_PAY', amountCentavos: '1000', promiseDate: '2026-02-31' }).expect(400);
    const floor = await http().post(`/collections/cases/${id}/restructure`).set(as(collector)).send({ tenorMonths: 24, annualRateBps: 0, reason: 'Zero interest' }).expect(400);
    expect(JSON.stringify(floor.body.message)).toMatch(/half the booked/);
    await http().get('/collections/cases?status=BOGUS').set(as(collector)).expect(400);
    const page = await http().get('/collections/cases?limit=1').set(as(collector)).expect(200);
    expect(page.body.length).toBeLessThanOrEqual(1);
    await setAsOf('2026-11-30');
  });

  it('servicing outage: the job changes nothing and the case page says the feed is down', async () => {
    const before = await h.ds.getRepository(CollectionCase).find({ order: { id: 'ASC' } });
    h.sim.set('servicing', 'outage');
    expect((await run().expect(503)).body.error).toBe('SERVICING_UNAVAILABLE');
    expect(await h.ds.getRepository(CollectionCase).find({ order: { id: 'ASC' } })).toEqual(before);
    const d = await http().get(`/collections/cases/${before[0].id}`).set(as(collector)).expect(200);
    expect(d.body.servicing).toBeNull();
    expect(d.body.servicingError).toMatch(/unavailable/);
  });

  it('enforces roles on every collections endpoint', async () => {
    const id = (await caseFor('SIM-LN-F7000001')).id;
    await http().get('/collections/cases').set(as(branch)).expect(403);
    await http().get(`/collections/cases/${id}`).set(as(risk)).expect(403);
    await http().get('/collections/cases').expect(401);
    await http().post('/collections/run-delinquency').set(as(officer)).expect(403);
    await act(id, { type: 'NOTE', note: 'not mine' }, officer).expect(403);
    await act(id, { type: 'NOTE', note: 'not mine' }, approver).expect(403);
    await http().put('/collections/demo/as-of').set(as(collector)).send({ asOf: '2026-12-01' }).expect(403);
    await http().post('/collections/demo/loans/SIM-LN-F7000001/payments').set(as(collector)).send({ amountCentavos: '100' }).expect(403);
    // Collectors still cannot open loan applications.
    await http().get(`/applications/${(await caseFor('SIM-LN-F7000001')).applicationId}`).set(as(collector)).expect((r) => expect([403, 404]).toContain(r.status));
  });
});
