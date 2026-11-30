import request from 'supertest';
import { bootHarness, Harness, PHP } from '../test/harness';

describe('Rule change with maker-checker, shadow mode and kill switch — PRD F8 (integration)', () => {
  let h: Harness;
  let risk: string, risk2: string, risk3: string, officer: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const v1 = { ageMin: 21, ageMax: 65, dtiCapBps: 4000, thinFileTradelines: 3, approveFrom: 700, referFrom: 600, incomeMismatchBps: 1000 };

  beforeAll(async () => {
    h = await bootHarness();
    [risk, risk2, risk3, officer] = await Promise.all([h.token('risk@whitebank.test'), h.token('risk2@whitebank.test'), h.token('risk3@whitebank.test'), h.token('officer@whitebank.test')]);
  });
  afterAll(() => h?.close());

  async function draft(name: string, amount: number, tenor: number) {
    const [a, p] = await Promise.all([h.applicant(name), h.product()]);
    const { body } = await http().post('/applications').set(as(officer))
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(amount), tenorMonths: tenor, purpose: 'Test', consent: true }).expect(201);
    return body as { id: string; rulesetVersion: string };
  }
  const submit = (id: string) => http().post(`/applications/${id}/submit`).set(as(officer)).expect(201).then((r) => r.body);

  it('F8: draft → test harness → submit → second user approves to shadow → live; in-flight drafts keep v1', async () => {
    // History for the harness: Maria scores 742 and is auto-approved under v1 (approve from 700).
    await submit((await draft('Maria Santos', 150_000, 24)).id);
    const inflight = await draft('Maria Santos', 150_000, 24); // created while v1 is live
    expect(inflight.rulesetVersion).toBe('ruleset-v1');

    // Credit risk tightens the auto-approve band to 760.
    const d = await http().post('/rulesets').set(as(risk)).send({ ...v1, approveFrom: 760, notes: 'Tighten the auto band' }).expect(201);
    expect(d.body).toMatchObject({ version: 'ruleset-v2', status: 'DRAFT' });

    await http().post(`/rulesets/${d.body.id}/submit`).set(as(risk)).expect(409); // must test first
    const t = await http().post(`/rulesets/${d.body.id}/test`).set(as(risk)).expect(201);
    expect(t.body.total).toBeGreaterThanOrEqual(1);
    expect(t.body.transitions['AUTO_APPROVE → REFER']).toBeGreaterThanOrEqual(1);
    await http().post(`/rulesets/${d.body.id}/submit`).set(as(risk)).expect(201);

    const self = await http().post(`/rulesets/${d.body.id}/approve`).set(as(risk)).send({ mode: 'SHADOW' }).expect(403);
    expect(self.body.message).toMatch(/Maker-checker/);
    await http().post(`/rulesets/${d.body.id}/approve`).set(as(risk2)).send({ mode: 'SHADOW' }).expect(201);

    // Shadow: the live outcome is unchanged, the shadow outcome is recorded alongside it.
    const s = await submit((await draft('Maria Santos', 150_000, 24)).id);
    expect(s.application.status).toBe('AUTO_APPROVED');
    expect(s.decision).toMatchObject({ outcome: 'AUTO_APPROVE', rulesetVersion: 'ruleset-v1', shadow: { version: 'ruleset-v2', outcome: 'REFER' } });
    const report = await http().get(`/rulesets/${d.body.id}/shadow-report`).set(as(risk)).expect(200);
    expect(report.body).toMatchObject({ decisions: 1, disagree: 1, disagreements: { 'AUTO_APPROVE → REFER': 1 } });

    // Maker-checker: the shadow approver cannot also make it live; a third user can.
    const twice = await http().post(`/rulesets/${d.body.id}/approve`).set(as(risk2)).send({ mode: 'LIVE' }).expect(403);
    expect(twice.body.message).toMatch(/approved the shadow run/);
    await http().post(`/rulesets/${d.body.id}/approve`).set(as(risk3)).send({ mode: 'LIVE' }).expect(201);
    const list = await http().get('/rulesets').set(as(risk)).expect(200);
    expect(list.body.find((r: { version: string }) => r.version === 'ruleset-v1').status).toBe('RETIRED');

    // A new application runs v2 and is referred; the draft created under v1 still decides with v1.
    const fresh = await draft('Maria Santos', 150_000, 24);
    expect(fresh.rulesetVersion).toBe('ruleset-v2');
    const v2 = await submit(fresh.id);
    expect(v2.decision).toMatchObject({ rulesetVersion: 'ruleset-v2', outcome: 'REFER' });
    expect(v2.decision.reasonCodes.map((c: { code: string }) => c.code)).toEqual(['SCORE_IN_REFER_BAND']);
    const old = await submit(inflight.id);
    expect(old.decision).toMatchObject({ rulesetVersion: 'ruleset-v1', outcome: 'AUTO_APPROVE' });

    // Both reproduce from their own stored thresholds.
    for (const x of [v2, old]) {
      const rep = await http().get(`/applications/${x.application.id}/decisions/${x.decision.id}/reproduce`).set(as(officer)).expect(200);
      expect(rep.body.reproducible).toBe(true);
    }
    const events = await http().get('/config-events').set(as(risk)).expect(200);
    expect(events.body.map((e: { action: string }) => e.action)).toEqual(expect.arrayContaining(['RULESET_DRAFTED', 'RULESET_TESTED', 'RULESET_SUBMITTED', 'RULESET_PUBLISHED_SHADOW', 'RULESET_PUBLISHED_LIVE']));

    // Restore v1 so the kill-switch test below runs on the original policy.
    const back = await http().post('/rulesets').set(as(risk)).send(v1).expect(201);
    await http().post(`/rulesets/${back.body.id}/test`).set(as(risk)).expect(201);
    await http().post(`/rulesets/${back.body.id}/submit`).set(as(risk)).expect(201);
    await http().post(`/rulesets/${back.body.id}/approve`).set(as(risk2)).send({ mode: 'LIVE' }).expect(201);
  });

  it('kill switch: every new decision goes to manual review; sanctions still decline', async () => {
    const p = await h.product();
    await http().post(`/products/${p.id}/kill-switch`).set(as(risk)).send({ paused: true }).expect(201);
    try {
      const maria = await submit((await draft('Maria Santos', 150_000, 24)).id);
      expect(maria.application.status).toBe('REFERRED');
      expect(maria.decision.reasonCodes.map((c: { code: string }) => c.code)).toContain('AUTOMATION_PAUSED');
      const ramon = await submit((await draft('Ramon Cruz', 50_000, 12)).id);
      expect(ramon.application.status).toBe('AUTO_DECLINED');
    } finally {
      await http().post(`/products/${p.id}/kill-switch`).set(as(risk)).send({ paused: false }).expect(201);
    }
    expect((await submit((await draft('Maria Santos', 150_000, 24)).id)).application.status).toBe('AUTO_APPROVED');
  });

  async function pending(approveFrom: number) {
    const d = await http().post('/rulesets').set(as(risk)).send({ ...v1, approveFrom }).expect(201);
    await http().post(`/rulesets/${d.body.id}/test`).set(as(risk)).expect(201);
    await http().post(`/rulesets/${d.body.id}/submit`).set(as(risk)).expect(201);
    return d.body.id as string;
  }

  it('regression: two rulesets approved to LIVE at the same moment leave exactly one LIVE', async () => {
    const [a, b] = [await pending(701), await pending(702)];
    const rs = await Promise.all([a, b].map((id) => http().post(`/rulesets/${id}/approve`).set(as(risk2)).send({ mode: 'LIVE' })));
    // Serialised by the lock: the second either replaces the first (201) or loses to the unique index (409).
    rs.forEach((r) => expect([201, 409]).toContain(r.status));
    expect(rs.some((r) => r.status === 201)).toBe(true);
    const list = await http().get('/rulesets').set(as(risk)).expect(200);
    expect(list.body.filter((r: { status: string }) => r.status === 'LIVE')).toHaveLength(1);
    // back to the original policy
    const back = await pending(700);
    await http().post(`/rulesets/${back}/approve`).set(as(risk2)).send({ mode: 'LIVE' }).expect(201);
  });

  it('regression: two drafts created at once get different versions (no 500)', async () => {
    const rs = await Promise.all([1, 2].map(() => http().post('/rulesets').set(as(risk)).send(v1)));
    expect(rs.map((r) => r.status)).toEqual([201, 201]);
    expect(new Set(rs.map((r) => r.body.version)).size).toBe(2);
    for (const r of rs) await http().post(`/rulesets/${r.body.id}/reject`).set(as(risk)).expect(201); // drafter withdraws own drafts
  });

  it('regression: only the drafter withdraws a draft; a submitted ruleset needs another user to reject it', async () => {
    const d = await http().post('/rulesets').set(as(risk)).send(v1).expect(201);
    await http().post(`/rulesets/${d.body.id}/reject`).set(as(risk2)).expect(403);
    await http().post(`/rulesets/${d.body.id}/submit`).set(as(risk2)).expect(403);
    await http().post(`/rulesets/${d.body.id}/test`).set(as(risk)).expect(201);
    await http().post(`/rulesets/${d.body.id}/submit`).set(as(risk)).expect(201);
    await http().post(`/rulesets/${d.body.id}/reject`).set(as(risk)).expect(403);
    await http().post(`/rulesets/${d.body.id}/reject`).set(as(risk2)).expect(201);
  });

  it('regression: shadow agreement and the test harness ignore the kill switch and compare against LIVE', async () => {
    const id = await pending(760);
    await http().post(`/rulesets/${id}/approve`).set(as(risk2)).send({ mode: 'SHADOW' }).expect(201);
    const p = await h.product();
    await http().post(`/products/${p.id}/kill-switch`).set(as(risk)).send({ paused: true }).expect(201);
    try {
      const s = await submit((await draft('Maria Santos', 150_000, 24)).id);
      expect(s.application.status).toBe('REFERRED'); // paused
      expect(s.decision.shadow).toMatchObject({ outcome: 'REFER', baselineVersion: expect.stringMatching(/^ruleset-v\d+$/), baselineOutcome: 'AUTO_APPROVE' });
      const rep = await http().get(`/rulesets/${id}/shadow-report`).set(as(risk)).expect(200);
      expect(rep.body).toMatchObject({ decisions: 1, disagree: 1, disagreements: { 'AUTO_APPROVE → REFER': 1 } });
      // A draft identical to the live thresholds must not report the paused decision as changed
      // (paused REFER vs unpaused AUTO_APPROVE would look like a policy change if the switch leaked in).
      const same = await http().post('/rulesets').set(as(risk)).send(v1).expect(201);
      const t = await http().post(`/rulesets/${same.body.id}/test`).set(as(risk)).expect(201);
      expect(t.body.samples.map((x: { reference: string }) => x.reference)).not.toContain(s.application.reference);
      await http().post(`/rulesets/${same.body.id}/reject`).set(as(risk)).expect(201);
    } finally {
      await http().post(`/products/${p.id}/kill-switch`).set(as(risk)).send({ paused: false }).expect(201);
      await http().post(`/rulesets/${id}/reject`).set(as(risk2)).expect(201);
    }
  });

  it('regression: a draft that leaves out the LTV cap inherits the live one', async () => {
    const d = await http().post('/rulesets').set(as(risk)).send(v1).expect(201);
    expect(d.body.params.ltvCapBps).toBe(8000);
    await http().post(`/rulesets/${d.body.id}/reject`).set(as(risk)).expect(201);
  });

  it('regression: the backfill migration adds the LTV cap to rulesets seeded before F5', async () => {
    const { BackfillLtvCap1796040000000 } = await import('../db/migrations/1796040000000-BackfillLtvCap');
    await h.ds.query(`UPDATE "rulesets" SET "params" = "params" - 'ltvCapBps' WHERE "status" = 'LIVE'`);
    const qr = h.ds.createQueryRunner();
    try { await new BackfillLtvCap1796040000000().up(qr); } finally { await qr.release(); }
    const [row] = await h.ds.query(`SELECT "params", "version" FROM "rulesets" WHERE "status" = 'LIVE'`);
    expect(row.params.ltvCapBps).toBe(8000);
    // ...and records what it changed in the configuration history
    const events = await http().get('/config-events').set(as(risk)).expect(200);
    expect(events.body.find((e: { action: string; payload: { version?: string } }) => e.action === 'RULESET_LTV_BACKFILLED' && e.payload.version === row.version)).toBeTruthy();
    // products show the ruleset new applications use
    const products = await http().get('/products').set(as(officer)).expect(200);
    expect(products.body.every((p: { rulesetVersion: string }) => p.rulesetVersion === row.version)).toBe(true);
  });

  it('rejects invalid thresholds and non-credit-risk users', async () => {
    await http().post('/rulesets').set(as(risk)).send({ ...v1, referFrom: 750 }).expect(400);
    await http().post('/rulesets').set(as(officer)).send(v1).expect(403);
    const p = await h.product();
    await http().post(`/products/${p.id}/kill-switch`).set(as(officer)).send({ paused: true }).expect(403);
  });
});
