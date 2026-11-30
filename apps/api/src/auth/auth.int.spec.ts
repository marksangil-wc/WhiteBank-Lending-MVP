import request from 'supertest';
import { bootHarness, Harness } from '../test/harness';

describe('Staff sign-in, sign-up and superadmin (integration)', () => {
  let h: Harness;
  const http = () => request(h.app.getHttpServer());
  const asBearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  beforeAll(async () => { h = await bootHarness(); });
  afterAll(() => h?.close());

  it('signs a seeded user in with email and password, and never returns the hash', async () => {
    const r = await http().post('/auth/sign-in').send({ email: 'Officer@WhiteBank.test', password: 'pass123' }).expect(201);
    expect(r.body.user).toMatchObject({ email: 'officer@whitebank.test', role: 'LOAN_OFFICER' });
    expect(JSON.stringify(r.body)).not.toMatch(/passwordHash|scrypt/);
    await http().get('/applicants').set(asBearer(r.body.token)).expect(200);
  });

  it('refuses a wrong password or an unknown email with the same message', async () => {
    const a = await http().post('/auth/sign-in').send({ email: 'officer@whitebank.test', password: 'nope-nope' }).expect(401);
    const b = await http().post('/auth/sign-in').send({ email: 'nobody@whitebank.test', password: 'pass123' }).expect(401);
    expect(a.body.message).toBe('Email or password is incorrect');
    expect(b.body.message).toBe(a.body.message);
  });

  it('demo sign-up creates a staff user who can sign in; approvers get no authority', async () => {
    const r = await http().post('/auth/sign-up').send({ name: 'Nora Approver', email: 'nora@whitebank.test', password: 'secret1', role: 'APPROVER' }).expect(201);
    expect(r.body.user).toMatchObject({ role: 'APPROVER', authorityLimitCentavos: null });
    await http().post('/auth/sign-in').send({ email: 'nora@whitebank.test', password: 'secret1' }).expect(201);
    await http().post('/auth/sign-up').send({ name: 'Nora Again', email: 'NORA@whitebank.test', password: 'secret1', role: 'LOAN_OFFICER' }).expect(409);
  });

  it('validates sign-up input, including the role', async () => {
    await http().post('/auth/sign-up').send({ name: 'X', email: 'x@whitebank.test', password: 'secret1', role: 'LOAN_OFFICER' }).expect(400);
    await http().post('/auth/sign-up').send({ name: 'Xavier', email: 'x@whitebank.test', password: '123', role: 'LOAN_OFFICER' }).expect(400);
    await http().post('/auth/sign-up').send({ name: 'Xavier', email: 'x@whitebank.test', password: 'secret1', role: 'SUPERADMIN' }).expect(400);
  });

  it('the superadmin opens the role picker and acts as a seeded user; staff tokens cannot', async () => {
    await http().post('/auth/superadmin/sign-in').send({ username: 'superadmin', password: 'wrong' }).expect(401);
    const sa = (await http().post('/auth/superadmin/sign-in').send({ username: 'superadmin', password: 'pass123' }).expect(201)).body.token;
    const users = (await http().get('/auth/demo-users').set(asBearer(sa)).expect(200)).body as Array<{ email: string }>;
    expect(users.map((u) => u.email)).toContain('ops@whitebank.test');
    const r = await http().post('/auth/demo-sign-in').set(asBearer(sa)).send({ email: 'ops@whitebank.test' }).expect(201);
    expect(r.body.user.role).toBe('LOAN_OPERATIONS');
    await http().post('/auth/demo-sign-in').send({ email: 'ops@whitebank.test' }).expect(401);
    await http().post('/auth/demo-sign-in').set(asBearer(r.body.token)).send({ email: 'approver@whitebank.test' }).expect(401);
    // A superadmin token is not a staff session.
    await http().get('/applications').set(asBearer(sa)).expect(401);
  });
});
