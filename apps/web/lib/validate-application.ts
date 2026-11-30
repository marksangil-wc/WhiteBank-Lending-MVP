import { peso, pesosToCentavos } from './money';
import type { Product } from './types';

/** Mirrors the backend rules for fast feedback; the API re-validates everything. */
export function validateForm(f: { applicantId: string; amount: string; tenor: string; purpose: string; consent?: boolean }, p?: Product) {
  const e: Record<string, string> = {};
  if (!f.applicantId) e.applicantId = 'Choose an applicant';
  const c = pesosToCentavos(f.amount);
  if (!c) e.amount = 'Enter an amount in pesos, up to 2 decimals';
  else if (p && (BigInt(c) < BigInt(p.minAmountCentavos) || BigInt(c) > BigInt(p.maxAmountCentavos))) e.amount = `Must be ${peso(p.minAmountCentavos)} – ${peso(p.maxAmountCentavos)}`;
  const t = Number(f.tenor);
  if (!Number.isInteger(t) || t <= 0) e.tenor = 'Enter whole months';
  else if (p && (t < p.minTenorMonths || t > p.maxTenorMonths)) e.tenor = `Must be ${p.minTenorMonths}–${p.maxTenorMonths} months`;
  if (!f.purpose.trim()) e.purpose = 'Enter the loan purpose';
  if (!f.consent) e.consent = 'The borrower must consent before any checks run';
  return e;
}
