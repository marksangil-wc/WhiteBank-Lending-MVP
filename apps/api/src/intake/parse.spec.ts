import { headerIndex, parseCsv, parseIsoDate, parsePesoAmount, readRow } from './parse';

describe('intake CSV parsing (PRD F4)', () => {
  it('converts peso amounts to centavos exactly, without floats', () => {
    expect(parsePesoAmount('150000')).toBe('15000000');
    expect(parsePesoAmount('150000.5')).toBe('15000050');
    expect(parsePesoAmount('0.29')).toBe('29'); // 0.29 * 100 is 28.999… as a float
    expect(parsePesoAmount('1,234,567.89')).toBe('123456789');
    expect(parsePesoAmount('₱ 20000.10')).toBe('2000010');
    expect(parsePesoAmount('9999999999999.99')).toBe('999999999999999');
  });

  it('rejects amounts that are not positive pesos with at most 2 decimals', () => {
    for (const bad of ['', '0', '0.00', '-100', '100.123', '1e5', 'abc', '12,34', '100.', '.5']) expect(parsePesoAmount(bad)).toBeNull();
  });

  it('accepts only real, past YYYY-MM-DD dates', () => {
    const today = new Date('2026-11-30T00:00:00Z');
    expect(parseIsoDate('1990-04-12', today)).toBe('1990-04-12');
    for (const bad of ['1990-02-30', '1990-13-01', '12/04/1990', '1990-4-12', '2027-01-01', '']) expect(parseIsoDate(bad, today)).toBeNull();
  });

  it('parses quoted fields, doubled quotes, CRLF and skips blank lines', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n\n1,2')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['1', '2']]);
    expect(() => parseCsv('a,"b')).toThrow(/Unclosed quote/);
  });

  it('requires every column in the header, in any order and case', () => {
    expect(headerIndex(['Purpose', 'Full Name', 'date_of_birth', 'amount', 'tenor-months'])).toMatchObject({ purpose: 0, full_name: 1, tenor_months: 4 });
    expect(() => headerIndex(['full_name', 'amount'])).toThrow(/Missing column\(s\): date_of_birth, tenor_months, purpose/);
  });

  it('collects every field error on a row', () => {
    const idx = headerIndex(['full_name', 'date_of_birth', 'amount', 'tenor_months', 'purpose']);
    const ok = readRow(['  Maria   Santos ', '1990-04-12', '150000.00', '24', 'Home repair'], idx);
    expect(ok).toEqual({ errors: [], fields: { fullName: 'Maria Santos', dateOfBirth: '1990-04-12', amountCentavos: '15000000', tenorMonths: 24, purpose: 'Home repair' } });
    const bad = readRow(['', '1990-02-30', '12.345', 'twelve', ''], idx);
    expect(bad.errors).toEqual([
      'Full name is required', 'Date of birth "1990-02-30" is not a valid YYYY-MM-DD date',
      'Amount "12.345" is not a positive peso amount with at most 2 decimals', 'Tenor "twelve" is not a whole number of months', 'Purpose is required',
    ]);
  });
});
