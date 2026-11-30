import request from 'supertest';
import { bootHarness, Harness } from '../test/harness';

const HEADER = 'full_name,date_of_birth,amount,tenor_months,purpose';

describe('Email or file intake — PRD F4 (integration)', () => {
  let h: Harness;
  let officer: string, branch: string, approver: string, ops: string;
  const http = () => request(h.app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const upload = (t: string, csv: string, filename = 'intake.csv') => http().post('/intake/batches').set(as(t)).send({ filename, csv });

  beforeAll(async () => {
    h = await bootHarness();
    [officer, branch, approver, ops] = await Promise.all(['officer', 'branch', 'approver', 'ops'].map((u) => h.token(`${u}@whitebank.test`)));
  });
  afterAll(() => h?.close());

  it('creates INTAKE drafts without consent, flags duplicates and invalid rows, and lists the batch', async () => {
    const csv = [HEADER,
      'Maria Santos,1990-04-12,"150,000.50",24,Home repair',
      'maria  santos,1990-04-12,90000,12,Second request in the same file',
      'Joel Reyes,1997-09-03,1000000,24,Too large',
      'Juan Dela Cruz,1980-01-01,50000,12,Not a customer',
      'Liza Navarro,1988-13-01,abc,12,Bad fields',
    ].join('\n');
    const r = await upload(branch, csv, 'branch-email.csv').expect(201);
    expect(r.body.batch).toMatchObject({ filename: 'branch-email.csv', totalRows: 5, createdCount: 1, duplicateCount: 1, invalidCount: 3 });
    const [created, dup, limit, unknown, bad] = r.body.rows;
    expect(created).toMatchObject({ rowNumber: 1, status: 'CREATED', errors: [], parsed: { amountCentavos: '15000050', tenorMonths: 24 } });
    expect(dup).toMatchObject({ status: 'DUPLICATE', applicationId: created.applicationId });
    expect(dup.errors[0]).toMatch(/Already has an open application \(WB-[0-9A-F]{8}, DRAFT\)/);
    expect(limit.errors).toEqual(['Amount must be between ₱20,000.00 and ₱500,000.00']);
    expect(unknown.errors).toEqual(['Not a WhiteBank customer: no applicant matches this name and date of birth']);
    expect(bad.errors).toHaveLength(2);

    const app = await http().get(`/applications/${created.applicationId}`).set(as(officer)).expect(200);
    expect(app.body.application).toMatchObject({ status: 'DRAFT', channel: 'INTAKE', amountCentavos: '15000050', consentGivenAt: null, consentVersion: null });
    expect(app.body.activity[0]).toMatchObject({ action: 'APPLICATION_CREATED', payload: { channel: 'INTAKE', intakeBatchId: r.body.batch.id } });

    const list = await http().get('/intake/batches').set(as(officer)).expect(200);
    expect(list.body.map((b: { id: string }) => b.id)).toContain(r.body.batch.id);
    const one = await http().get(`/intake/batches/${r.body.batch.id}`).set(as(officer)).expect(200);
    expect(one.body.rows[0].applicationReference).toBe(app.body.application.reference);
  });

  it('refuses to submit an intake draft until consent is recorded, then decides it', async () => {
    const r = await upload(officer, `${HEADER}\nBea Ramirez,1991-03-14,100000,24,Tuition\n`).expect(201);
    const id = r.body.rows[0].applicationId;
    const s = await http().post(`/applications/${id}/submit`).set(as(officer)).expect(409);
    expect(s.body.message).toMatch(/consent/);
    await http().post(`/applications/${id}/consent`).set(as(approver)).expect(403);
    const c = await http().post(`/applications/${id}/consent`).set(as(officer)).expect(201);
    expect(c.body).toMatchObject({ consentVersion: 'consent-v1' });
    expect(c.body.consentGivenAt).toBeTruthy();
    await http().post(`/applications/${id}/consent`).set(as(officer)).expect(409); // already recorded
    await http().post(`/applications/${id}/submit`).set(as(officer)).expect(201);
    await http().post(`/applications/${id}/consent`).set(as(officer)).expect(409); // no longer a draft
    const d = await http().get(`/applications/${id}`).set(as(officer));
    expect(d.body.activity.map((e: { action: string }) => e.action).slice(0, 3)).toEqual(['APPLICATION_CREATED', 'CONSENT_RECORDED', 'APPLICATION_SUBMITTED']);
  });

  it('regression: no payslip scan or income confirmation before consent', async () => {
    const r = await upload(officer, `${HEADER}\nJoel Reyes,1997-09-03,100000,24,Laptop\n`).expect(201);
    const id = r.body.rows[0].applicationId;
    expect((await http().post(`/applications/${id}/documents/payslip`).set(as(officer)).expect(409)).body.error).toBe('CONSENT_REQUIRED');
    await http().post(`/applications/${id}/consent`).set(as(officer)).expect(201);
    await http().post(`/applications/${id}/documents/payslip`).set(as(officer)).expect(201);
    await http().post(`/applications/${id}/withdraw`).set(as(officer)).send({ reason: 'Test cleanup' }).expect(201); // leave Joel with no open application
  });

  it('regression: duplicate details are decided per viewer when a batch is read', async () => {
    const r = await upload(officer, `${HEADER}\nLiza Navarro,1988-07-30,90000,12,Clinic\n`).expect(201);
    const appId = r.body.rows[0].applicationId as string;
    await h.ds.query(`UPDATE "applications" SET "status" = 'OFFER_ACCEPTED' WHERE "id" = $1`, [appId]); // hidden from branch officers
    const dup = await upload(officer, `${HEADER}\nLiza Navarro,1988-07-30,90000,12,Clinic again\n`).expect(201);
    expect(dup.body.rows[0].errors[0]).toMatch(/\(WB-[0-9A-F]+, OFFER_ACCEPTED\)/); // the loan officer may see it
    const asBranch = await http().get(`/intake/batches/${dup.body.batch.id}`).set(as(branch)).expect(200);
    expect(asBranch.body.rows[0]).toMatchObject({ applicationId: null, applicationReference: null, errors: ['Already has an open application for this product'] });
    await h.ds.query(`UPDATE "applications" SET "status" = 'WITHDRAWN' WHERE "id" = $1`, [appId]); // leave Liza with no open application
  });

  it('regression: a duplicate row hides an application the uploader cannot see', async () => {
    // Make Bea's open application one a branch officer can't see (booking stage).
    const r = await upload(officer, `${HEADER}\nBea Ramirez,1991-03-14,90000,12,Laptop\n`).expect(201);
    const appId = r.body.rows[0].applicationId ?? r.body.rows[0].errors.join();
    const target = r.body.rows[0].status === 'CREATED' ? appId : null;
    if (target) await h.ds.query(`UPDATE "applications" SET "status" = 'BOOKED' WHERE "id" = $1`, [target]);
    else await h.ds.query(`UPDATE "applications" SET "status" = 'BOOKED' WHERE "id" = (SELECT a."id" FROM "applications" a JOIN "applicants" p ON p."id" = a."applicantId" WHERE p."fullName" = 'Bea Ramirez' AND a."status" NOT IN ('WITHDRAWN','DECLINED','AUTO_DECLINED','DISBURSED') LIMIT 1)`);
    const b = await upload(branch, `${HEADER}\nBea Ramirez,1991-03-14,90000,12,Laptop again\n`).expect(201);
    expect(b.body.rows[0]).toMatchObject({ status: 'DUPLICATE', applicationId: null, errors: ['Already has an open application for this product'] });
  });

  it('treats a withdrawn application as closed, so a new draft can be created', async () => {
    const first = await upload(officer, `${HEADER}\nJoel Reyes,1997-09-03,50000,12,Laptop\n`).expect(201);
    expect(first.body.rows[0].status).toBe('CREATED');
    await http().post(`/applications/${first.body.rows[0].applicationId}/withdraw`).set(as(officer)).send({ reason: 'Borrower changed plans' }).expect(201);
    const again = await upload(officer, `${HEADER}\nJoel Reyes,1997-09-03,60000,12,Laptop\n`).expect(201);
    expect(again.body.rows[0].status).toBe('CREATED');
  });

  it('rejects a bad file: missing columns, no rows, too many rows, too large, not .csv', async () => {
    expect((await upload(officer, 'full_name,amount\nMaria Santos,1000').expect(400)).body.message).toMatch(/Missing column/);
    expect((await upload(officer, HEADER).expect(400)).body.message).toMatch(/no data rows/);
    const rows = Array.from({ length: 201 }, () => 'X,1990-01-01,1,1,x').join('\n');
    expect((await upload(officer, `${HEADER}\n${rows}`).expect(400)).body.message).toMatch(/at most 200/);
    const big = `${HEADER}\n${'Maria Santos,1990-04-12,50000,12,'.padEnd(70 * 1024, 'x')}`;
    expect((await upload(officer, big).expect(400)).body.message.join(' ')).toMatch(/larger than 64 KB/);
    await upload(officer, `${HEADER}\nMaria Santos,1990-04-12,50000,12,x`, 'intake.xlsx').expect(400);
  });

  it('only loan and branch officers may upload or view intake batches', async () => {
    await upload(approver, `${HEADER}\nMaria Santos,1990-04-12,50000,12,x`).expect(403);
    await upload(ops, `${HEADER}\nMaria Santos,1990-04-12,50000,12,x`).expect(403);
    await http().get('/intake/batches').set(as(approver)).expect(403);
    await http().get('/intake/batches/00000000-0000-0000-0000-000000000000').set(as(ops)).expect(403);
    await http().get('/intake/batches/00000000-0000-0000-0000-000000000000').set(as(officer)).expect(404);
    await http().post('/intake/batches').send({ filename: 'a.csv', csv: HEADER }).expect(401);
  });
  // Must stay last: once the limit is hit, the throttler blocks this client for the rest of the minute.
  it('regression: intake uploads are rate-limited per client', async () => {
    process.env.INTAKE_UPLOAD_LIMIT = '2';
    try {
      const codes: number[] = [];
      for (let i = 0; i < 4; i++) codes.push((await upload(officer, `${HEADER}\n`)).status);
      expect(codes).toContain(429);
    } finally { process.env.INTAKE_UPLOAD_LIMIT = '100000'; }
  });

});
