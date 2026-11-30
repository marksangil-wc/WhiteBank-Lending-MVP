/** Money in the UI stays as integer centavos in strings/BigInt. Never parseFloat a peso amount. */

export function pesosToCentavos(input: string): string | null {
  const s = input.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const c = BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2));
  return c > 0n ? c.toString() : null;
}

export function peso(centavos: string | bigint | null | undefined): string {
  if (centavos === null || centavos === undefined) return '—';
  const c = BigInt(centavos);
  const neg = c < 0n;
  const abs = neg ? -c : c;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${neg ? '-' : ''}₱${whole}.${frac}`;
}
