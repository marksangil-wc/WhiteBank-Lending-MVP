import { decide, DecisionInputs, RULESET_V1 } from './decision-engine';

const PHP = (n: number) => String(n * 100);
// Carlo Mendoza (PRD F5): ₱4.5M over 240 months at 7.5% against a ₱5.6M condo; auto-approve limit 0.
const carlo = (over: Partial<DecisionInputs> = {}): DecisionInputs => ({
  asOfDate: '2026-11-30', dateOfBirth: '1986-05-22', monthlyIncomeCentavos: PHP(180_000), employmentMonths: 96,
  amountCentavos: PHP(4_500_000), tenorMonths: 240, annualRateBps: 750, autoApproveLimitCentavos: '0',
  bureau: { bureauScore: 702, tradelines: 8, existingDefault: false, monthlyDebtCentavos: PHP(8_000) },
  aml: { sanctionsHit: false, watchlist: [] },
  secured: true, appraisedValueCentavos: PHP(5_600_000), ruleset: RULESET_V1,
  ...over,
});
const ltv = (r: ReturnType<typeof decide>) => r.ruleResults.find((x) => x.code === 'LTV');
const codes = (r: ReturnType<typeof decide>) => r.reasonCodes.map((x) => x.code);

describe('LTV rule (PRD F5)', () => {
  it('80.4% refers with LTV_ABOVE_CAP and shows the ratio', () => {
    const r = decide(carlo());
    expect(r.outcome).toBe('REFER');
    expect(codes(r)).toContain('LTV_ABOVE_CAP');
    expect(ltv(r)).toMatchObject({ outcome: 'REFER', detail: 'LTV 80.4% of appraised value', name: 'Loan-to-value cap 80%' });
  });

  it('exactly 80.0% passes', () => {
    const r = decide(carlo({ amountCentavos: PHP(4_480_000) }));
    expect(ltv(r)).toMatchObject({ outcome: 'PASS', detail: 'LTV 80.0% of appraised value' });
    expect(codes(r)).not.toContain('LTV_ABOVE_CAP');
    expect(codes(r)).toEqual(['ABOVE_AUTO_LIMIT']); // every home loan is reviewed
  });

  it('one centavo over the cap refers', () => {
    const r = decide(carlo({ amountCentavos: String(4_480_000_00 + 1) }));
    expect(ltv(r)?.outcome).toBe('REFER');
  });

  it('a ruleset without ltvCapBps runs no LTV rule (old rulesets reproduce)', () => {
    const { ltvCapBps: _drop, ...old } = RULESET_V1;
    const r = decide(carlo({ ruleset: old }));
    expect(ltv(r)).toBeUndefined();
    expect(codes(r)).toEqual(['ABOVE_AUTO_LIMIT']);
  });

  it('unsecured inputs never get an LTV rule, so personal-loan decisions are unchanged', () => {
    const r = decide(carlo({ secured: undefined, appraisedValueCentavos: undefined }));
    expect(ltv(r)).toBeUndefined();
  });

  it('a secured case without an appraised value refers rather than passing', () => {
    const r = decide(carlo({ appraisedValueCentavos: null }));
    expect(ltv(r)).toMatchObject({ outcome: 'REFER', detail: 'No appraised value' });
  });
});
