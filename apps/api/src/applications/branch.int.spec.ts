import request from 'supertest';
import { bootHarness, Harness, PHP } from '../test/harness';

describe('Branch-assisted application with income mismatch — PRD F3 (integration)', () => {
  let h: Harness;
  let branch: string, officer: string, approver: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    h = await bootHarness();
    [branch, officer, approver] = await Promise.all([h.token('branch@whitebank.test'), h.token('officer@whitebank.test'), h.token('approver@whitebank.test')]);
  });
  afterEach(() => h?.sim.set('ocr', 'ok'));
  afterAll(() => h?.close());

  async function lizaDraft() {
    const [a, p] = await Promise.all([h.applicant('Liza Navarro'), h.product()]);
    const r = await http().post('/applications').set(as(branch))
      .send({ applicantId: a.id, productId: p.id, amountCentavos: PHP(300_000), tenorMonths: 36, purpose: 'Clinic equipment', consent: true }).expect(201);
    return r.body;
  }

  it('F3: branch capture → payslip OCR flags mismatch → verified income → referred for INCOME_MISMATCH → officer reviews', async () => {
    const draft = await lizaDraft();
    expect(draft).toMatchObject({ channel: 'BRANCH', consentVersion: 'consent-v1' });

    const scan = await http().post(`/applications/${draft.id}/documents/payslip`).set(as(branch)).expect(201);
    expect(scan.body).toMatchObject({ mismatch: true, extraction: { monthlyIncomeCentavos: PHP(58_000), source: 'SIMULATED_OCR' } });

    await http().post(`/applications/${draft.id}/submit`).set(as(branch)).expect(409); // must confirm income first
    await http().post(`/applications/${draft.id}/verified-income`).set(as(branch)).send({ monthlyIncomeCentavos: PHP(58_000) }).expect(201);

    const s = await http().post(`/applications/${draft.id}/submit`).set(as(branch)).expect(201);
    expect(s.body.application.status).toBe('REFERRED');
    expect(s.body.decision.reasonCodes.map((c: { code: string }) => c.code)).toEqual(expect.arrayContaining(['INCOME_MISMATCH']));
    expect(s.body.decision.inputs).toMatchObject({ monthlyIncomeCentavos: PHP(70_000), verifiedIncomeCentavos: PHP(58_000) });

    // Review continues as in F2: the branch officer cannot, the loan officer can.
    await http().post(`/applications/${draft.id}/recommend`).set(as(branch)).send({ action: 'APPROVE' }).expect(403);
    await http().post(`/applications/${draft.id}/recommend`).set(as(officer))
      .send({ action: 'COUNTER_OFFER', counterAmountCentavos: PHP(150_000), counterTenorMonths: 36, note: 'Sized to verified income' }).expect(201);
    await http().post(`/applications/${draft.id}/decide`).set(as(approver)).send({ decision: 'APPROVE' }).expect(201);

    const d = await http().get(`/applications/${draft.id}`).set(as(officer));
    expect(d.body.documents).toHaveLength(1);
    expect(d.body.activity.map((e: { action: string }) => e.action).slice(0, 4)).toEqual(['APPLICATION_CREATED', 'PAYSLIP_SCANNED', 'INCOME_VERIFIED', 'APPLICATION_SUBMITTED']);
  });

  it('regression: confirmed income cannot exceed the payslip, and a lower figure does not hide the mismatch', async () => {
    const draft = await lizaDraft();
    await http().post(`/applications/${draft.id}/documents/payslip`).set(as(branch)).expect(201);
    const r = await http().post(`/applications/${draft.id}/verified-income`).set(as(branch)).send({ monthlyIncomeCentavos: PHP(70_000) }).expect(400);
    expect(r.body.message).toMatch(/cannot exceed the payslip reading of ₱58,000.00/);
    await http().post(`/applications/${draft.id}/verified-income`).set(as(branch)).send({ monthlyIncomeCentavos: PHP(55_000) }).expect(201);
    const s = await http().post(`/applications/${draft.id}/submit`).set(as(branch)).expect(201);
    expect(s.body.decision.inputs).toMatchObject({ payslipIncomeCentavos: PHP(58_000), verifiedIncomeCentavos: PHP(55_000) });
    expect(s.body.decision.reasonCodes.map((c: { code: string }) => c.code)).toContain('INCOME_MISMATCH');
  });

  it('regression: re-scanning clears the confirmed income, which must be confirmed again', async () => {
    const draft = await lizaDraft();
    await http().post(`/applications/${draft.id}/documents/payslip`).set(as(branch)).expect(201);
    await http().post(`/applications/${draft.id}/verified-income`).set(as(branch)).send({ monthlyIncomeCentavos: PHP(58_000) }).expect(201);
    await http().post(`/applications/${draft.id}/documents/payslip`).set(as(branch)).expect(201);
    await http().post(`/applications/${draft.id}/submit`).set(as(branch)).expect(409);
    const d = await http().get(`/applications/${draft.id}`).set(as(branch));
    expect(d.body.application.verifiedIncomeCentavos).toBeNull();
    expect(d.body.activity.at(-1)).toMatchObject({ action: 'PAYSLIP_SCANNED', payload: { clearedConfirmedIncome: true } });
  });

  it('OCR outage: nothing is stored and the scan can be retried', async () => {
    const draft = await lizaDraft();
    h.sim.set('ocr', 'outage');
    expect((await http().post(`/applications/${draft.id}/documents/payslip`).set(as(branch)).expect(503)).body.error).toBe('OCR_UNAVAILABLE');
    h.sim.set('ocr', 'ok');
    await http().post(`/applications/${draft.id}/documents/payslip`).set(as(branch)).expect(201);
  });

  it('income can only be confirmed after a payslip scan, on a draft, as whole centavos', async () => {
    const draft = await lizaDraft();
    await http().post(`/applications/${draft.id}/verified-income`).set(as(branch)).send({ monthlyIncomeCentavos: PHP(58_000) }).expect(409);
    await http().post(`/applications/${draft.id}/documents/payslip`).set(as(branch)).expect(201);
    await http().post(`/applications/${draft.id}/verified-income`).set(as(branch)).send({ monthlyIncomeCentavos: '58000.5' }).expect(400);
  });

  it('branch officers cannot see approver or operations stages, or act on review', async () => {
    const r = await http().get('/applications').set(as(branch)).expect(200);
    expect(r.body.every((a: { status: string }) => !['OFFER_ACCEPTED', 'BOOKING_PENDING', 'BOOKED', 'DISBURSED'].includes(a.status))).toBe(true);
    await http().get('/compliance/escalations').set(as(branch)).expect(403);
  });
});
