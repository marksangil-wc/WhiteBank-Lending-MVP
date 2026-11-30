import { describe, expect, it } from 'vitest';
import type { Product } from './types';
import { validateForm } from './validate-application';

const p = { minAmountCentavos: '2000000', maxAmountCentavos: '50000000', minTenorMonths: 6, maxTenorMonths: 36 } as Product;
const ok = { applicantId: 'a', amount: '150000', tenor: '24', purpose: 'Repair', consent: true };

describe('validateForm', () => {
  it('accepts a complete in-limit application', () => expect(validateForm(ok, p)).toEqual({}));
  it('flags every missing field', () => expect(Object.keys(validateForm({ applicantId: '', amount: '', tenor: '', purpose: ' ' }, p)).sort()).toEqual(['amount', 'applicantId', 'consent', 'purpose', 'tenor']));
  it('requires borrower consent', () => expect(validateForm({ ...ok, consent: false }, p).consent).toMatch(/consent/));
  it('flags amounts outside product limits', () => {
    expect(validateForm({ ...ok, amount: '19999.99' }, p).amount).toMatch(/₱20,000.00/);
    expect(validateForm({ ...ok, amount: '500000.01' }, p).amount).toBeDefined();
    expect(validateForm({ ...ok, amount: '500000' }, p).amount).toBeUndefined();
  });
  it('flags tenors outside product limits or not whole', () => {
    expect(validateForm({ ...ok, tenor: '5' }, p).tenor).toBeDefined();
    expect(validateForm({ ...ok, tenor: '12.5' }, p).tenor).toBeDefined();
  });
});
