import request from 'supertest';
import { bootHarness, Harness } from './test/harness';

describe('Security hardening (integration)', () => {
  let h: Harness;
  const http = () => request(h.app.getHttpServer());
  beforeAll(async () => { h = await bootHarness(); });
  afterAll(() => h?.close());

  it('sends security headers (helmet)', async () => {
    const r = await http().get('/health').expect(200);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });

  it('only loan officers can list applicants, and without date of birth or sim profile', async () => {
    const ops = await h.token('ops@whitebank.test');
    await http().get('/applicants').set('Authorization', `Bearer ${ops}`).expect(403);
    const officer = await h.token('officer@whitebank.test');
    const r = await http().get('/applicants').set('Authorization', `Bearer ${officer}`).expect(200);
    expect(Object.keys(r.body[0]).sort()).toEqual(['employer', 'fullName', 'id', 'monthlyIncomeCentavos']);
  });

  it('demo user list exposes no authority limits', async () => {
    const r = await http().get('/auth/demo-users').expect(200);
    expect(Object.keys(r.body[0]).sort()).toEqual(['email', 'id', 'name', 'role']);
  });

  it('only operations can flip simulated provider modes', async () => {
    const officer = await h.token('officer@whitebank.test');
    await http().put('/simulation').set('Authorization', `Bearer ${officer}`).send({ provider: 'core', mode: 'outage' }).expect(403);
    const ops = await h.token('ops@whitebank.test');
    await http().put('/simulation').set('Authorization', `Bearer ${ops}`).send({ provider: 'core', mode: 'ok' }).expect(200);
  });

  it('a role change takes effect immediately for an existing token', async () => {
    const t = await h.token('officer2@whitebank.test');
    await http().get('/applicants').set('Authorization', `Bearer ${t}`).expect(200);
    await h.ds.query(`UPDATE users SET role = 'LOAN_OPERATIONS' WHERE email = 'officer2@whitebank.test'`);
    try {
      await http().get('/applicants').set('Authorization', `Bearer ${t}`).expect(403);
    } finally {
      await h.ds.query(`UPDATE users SET role = 'LOAN_OFFICER' WHERE email = 'officer2@whitebank.test'`);
    }
  });

  it('with DEMO_MODE=false the demo sign-in and simulation controls do not exist', async () => {
    const ops = await h.token('ops@whitebank.test');
    process.env.DEMO_MODE = 'false';
    try {
      await http().get('/auth/demo-users').expect(404);
      await http().post('/auth/demo-sign-in').send({ email: 'ops@whitebank.test' }).expect(404);
      await http().put('/simulation').set('Authorization', `Bearer ${ops}`).send({ provider: 'core', mode: 'ok' }).expect(404);
    } finally {
      delete process.env.DEMO_MODE;
    }
  });

  it('rate-limits demo sign-in (20 per minute)', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 25; i++) codes.push((await http().post('/auth/demo-sign-in').send({ email: 'approver@whitebank.test' })).status);
    expect(codes).toContain(429);
  });
});
