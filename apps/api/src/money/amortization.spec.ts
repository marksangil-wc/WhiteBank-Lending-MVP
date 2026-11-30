import { amortize, monthlyInstalment } from './amortization';

describe('amortize', () => {
  it.each([
    [15_000_000n, 2400, 24],
    [20_000_000n, 2400, 36],
    [2_000_000n, 2400, 6],
    [33_333_33n, 1999, 13],
    [50_000_000n, 0, 12],
  ])('reconciles exactly for %s centavos at %s bps over %s months', (p, bps, n) => {
    const s = amortize(p, bps, n);
    const sumPrincipal = s.lines.reduce((a, l) => a + l.principal, 0n);
    const sumInterest = s.lines.reduce((a, l) => a + l.interest, 0n);
    const sumTotal = s.lines.reduce((a, l) => a + l.total, 0n);
    expect(s.lines).toHaveLength(n);
    expect(sumPrincipal).toBe(p);
    expect(sumInterest).toBe(s.totalInterest);
    expect(sumTotal).toBe(p + s.totalInterest);
    expect(s.lines[n - 1].balanceAfter).toBe(0n);
    s.lines.forEach((l) => expect(l.total).toBe(l.principal + l.interest));
  });

  it('computes the known instalment for ₱150,000 at 24% over 24 months', () => {
    // 150000 × 0.02 / (1 − 1.02^−24) = 7,930.66458… → ₱7,930.66 (checked with Python Decimal, prec 50)
    expect(monthlyInstalment(15_000_000n, 2400, 24)).toBe(793_066n);
  });

  it('rejects invalid inputs', () => {
    expect(() => amortize(0n, 2400, 12)).toThrow(RangeError);
    expect(() => amortize(100n, -1, 12)).toThrow(RangeError);
    expect(() => amortize(100n, 2400, 0)).toThrow(RangeError);
  });
});
