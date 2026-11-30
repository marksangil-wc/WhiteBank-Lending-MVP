import { isSafeToReset } from './reset-demo';

const local = 'postgres://whitebank:whitebank@localhost:5433/whitebank_lending';

describe('isSafeToReset', () => {
  it('allows a local database in demo mode', () => expect(isSafeToReset({ DATABASE_URL: local }).ok).toBe(true));
  it.each([
    [{ DATABASE_URL: local, NODE_ENV: 'production' }, /production/],
    [{ DATABASE_URL: local, DEMO_MODE: 'false' }, /DEMO_MODE/],
    [{ DATABASE_URL: 'postgres://u:p@db.dev.example.com:5432/x' }, /not local/],
    [{ DATABASE_URL: 'not a url' }, /not a valid URL/],
  ])('refuses %o', (env, reason) => {
    const r = isSafeToReset(env);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(reason);
  });
});
