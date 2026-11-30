import { describe, expect, it } from 'vitest';
import { peso, pesosToCentavos } from './money';

describe('pesosToCentavos', () => {
  it.each([['150000', '15000000'], ['150,000.50', '15000050'], ['0.01', '1'], ['7930.6', '793060']])('%s → %s', (i, o) => expect(pesosToCentavos(i)).toBe(o));
  it.each(['', 'abc', '1.234', '-5', '0', '1e5', '0.00'])('rejects %j', (i) => expect(pesosToCentavos(i)).toBeNull());
  it('is exact for amounts that break floating point', () => expect(pesosToCentavos('0.29')).toBe('29'));
});

describe('peso', () => {
  it('formats centavos with grouping and two decimals', () => {
    expect(peso('793066')).toBe('₱7,930.66');
    expect(peso(15000000n)).toBe('₱150,000.00');
    expect(peso('5')).toBe('₱0.05');
    expect(peso(null)).toBe('—');
  });
});
