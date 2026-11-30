import { customerAuthLimit, getJwtSecret, isDemoMode, throttleLimit } from './config';

describe('config', () => {
  it.each([[undefined], [''], ['short'], ['change-me-dev-only-but-padded-to-be-long-enough']])('refuses a missing, short or placeholder JWT secret (%p)', (v) => {
    expect(() => getJwtSecret({ JWT_SECRET: v })).toThrow(/JWT_SECRET/);
  });
  it('accepts a 32+ character secret', () => {
    expect(getJwtSecret({ JWT_SECRET: 'a'.repeat(32) })).toBe('a'.repeat(32));
  });
  it('demo mode is on unless DEMO_MODE=false', () => {
    expect(isDemoMode({})).toBe(true);
    expect(isDemoMode({ DEMO_MODE: 'false' })).toBe(false);
  });
  it('throttle limit defaults to 300 and ignores junk', () => {
    expect(throttleLimit({})).toBe(300);
    expect(throttleLimit({ THROTTLE_LIMIT: 'abc' })).toBe(300);
    expect(throttleLimit({ THROTTLE_LIMIT: '5' })).toBe(5);
  });
});

describe('customerAuthLimit', () => {
  it('defaults to 10 and accepts only positive integers', () => {
    expect(customerAuthLimit({})).toBe(10);
    expect(customerAuthLimit({ CUSTOMER_AUTH_LIMIT: '3' })).toBe(3);
    expect(customerAuthLimit({ CUSTOMER_AUTH_LIMIT: '0' })).toBe(10);
    expect(customerAuthLimit({ CUSTOMER_AUTH_LIMIT: 'abc' })).toBe(10);
  });
});
