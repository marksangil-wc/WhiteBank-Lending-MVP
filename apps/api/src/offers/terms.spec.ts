import { disclose, disclosureHash } from './terms';

describe('disclose', () => {
  it('discloses the F1 offer exactly: ₱150,000 at 24% over 24 months', () => {
    const d = disclose('15000000', 24, 2400);
    expect(d.instalmentCentavos).toBe('793066');
    expect(BigInt(d.totalRepayableCentavos)).toBe(15_000_000n + BigInt(d.totalInterestCentavos));
    expect(d.effectiveAnnualRateBps).toBe(2682); // (1.02^12 − 1) = 26.824%
  });
  it('binds the signature hash to the exact terms', () => {
    const a = disclosureHash('app-1', disclose('15000000', 24, 2400));
    expect(disclosureHash('app-1', disclose('15000000', 24, 2400))).toBe(a);
    expect(disclosureHash('app-1', disclose('15000000', 23, 2400))).not.toBe(a);
    expect(disclosureHash('app-2', disclose('15000000', 24, 2400))).not.toBe(a);
  });
});
