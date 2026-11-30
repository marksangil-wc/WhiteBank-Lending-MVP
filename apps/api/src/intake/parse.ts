/** Pure CSV parsing and field validation for email or file intake (PRD F4). No database access. */

export const MAX_ROWS = 200;
export const MAX_CSV_CHARS = 64 * 1024;

export const COLUMNS = ['full_name', 'date_of_birth', 'amount', 'tenor_months', 'purpose'] as const;
type Column = (typeof COLUMNS)[number];

/** Splits CSV text into records (RFC 4180: quoted fields, doubled quotes, CRLF or LF). */
export function parseCsv(text: string): string[][] {
  const records: string[][] = [];
  let field = '', record: string[] = [], quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { record.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      record.push(field); records.push(record); field = ''; record = [];
    } else field += c;
  }
  if (quoted) throw new Error('Unclosed quote in the file');
  if (field !== '' || record.length) { record.push(field); records.push(record); }
  return records.filter((r) => r.some((f) => f.trim() !== ''));
}

/** Maps the header row to column positions; throws with a readable message when a column is missing. */
export function headerIndex(header: string[]): Record<Column, number> {
  const norm = header.map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const missing = COLUMNS.filter((c) => !norm.includes(c));
  if (missing.length) throw new Error(`Missing column(s): ${missing.join(', ')}. Expected header: ${COLUMNS.join(',')}`);
  return Object.fromEntries(COLUMNS.map((c) => [c, norm.indexOf(c)])) as Record<Column, number>;
}

/** Pesos with up to 2 decimals (optional thousands commas) → integer centavos, using string math only. */
export function parsePesoAmount(input: string): string | null {
  const m = /^(\d{1,3}(?:,\d{3})+|\d{1,13})(?:\.(\d{1,2}))?$/.exec(input.trim().replace(/^₱\s*/, ''));
  if (!m) return null;
  const centavos = BigInt(m[1].replace(/,/g, '')) * 100n + BigInt((m[2] ?? '').padEnd(2, '0'));
  return centavos > 0n ? centavos.toString() : null;
}

/** A real calendar date in YYYY-MM-DD, not in the future. */
export function parseIsoDate(input: string, today = new Date()): string | null {
  const s = input.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.toISOString().slice(0, 10) !== s) return null;
  return s <= today.toISOString().slice(0, 10) ? s : null;
}

export interface RowFields { fullName: string; dateOfBirth: string; amountCentavos: string | null; tenorMonths: number | null; purpose: string }

/** Reads and checks the fields of one record; product limits and the customer match happen in the service. */
export function readRow(record: string[], idx: Record<Column, number>): { fields: RowFields; errors: string[] } {
  const get = (c: Column) => (record[idx[c]] ?? '').trim();
  const errors: string[] = [];
  const fullName = get('full_name').replace(/\s+/g, ' ');
  if (!fullName) errors.push('Full name is required');
  else if (fullName.length > 120) errors.push('Full name is too long');
  const dobRaw = get('date_of_birth');
  const dateOfBirth = parseIsoDate(dobRaw);
  if (!dateOfBirth) errors.push(dobRaw ? `Date of birth "${dobRaw}" is not a valid YYYY-MM-DD date` : 'Date of birth is required');
  const amountRaw = get('amount');
  const amountCentavos = parsePesoAmount(amountRaw);
  if (!amountCentavos) errors.push(amountRaw ? `Amount "${amountRaw}" is not a positive peso amount with at most 2 decimals` : 'Amount is required');
  const tenorRaw = get('tenor_months');
  const tenorMonths = /^\d{1,3}$/.test(tenorRaw) && Number(tenorRaw) > 0 ? Number(tenorRaw) : null;
  if (tenorMonths === null) errors.push(tenorRaw ? `Tenor "${tenorRaw}" is not a whole number of months` : 'Tenor is required');
  const purpose = get('purpose');
  if (!purpose) errors.push('Purpose is required');
  else if (purpose.length > 200) errors.push('Purpose must be at most 200 characters');
  return { fields: { fullName, dateOfBirth: dateOfBirth ?? dobRaw, amountCentavos, tenorMonths, purpose }, errors };
}
