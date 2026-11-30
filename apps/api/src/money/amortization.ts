import Decimal from 'decimal.js';

/**
 * Exact monthly amortization in integer centavos.
 *
 * Rounding rule (documented for Finance):
 *  - monthly rate r = annualRateBps / 10000 / 12, kept at full Decimal precision
 *  - instalment = P·r / (1 − (1+r)^−n), rounded HALF-UP to the centavo
 *  - each month: interest = balance·r rounded HALF-UP; principal = instalment − interest
 *  - final month: principal = remaining balance (absorbs all rounding), total = principal + interest
 * Therefore Σprincipal = P exactly and Σtotal = P + Σinterest exactly.
 */
const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export interface AmortLine { seq: number; principal: bigint; interest: bigint; total: bigint; balanceAfter: bigint }
export interface AmortSchedule { instalment: bigint; totalInterest: bigint; lines: AmortLine[] }

function toCentavos(d: Decimal): bigint {
  return BigInt(d.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0));
}

export function monthlyInstalment(principal: bigint, annualRateBps: number, tenorMonths: number): bigint {
  assertInputs(principal, annualRateBps, tenorMonths);
  const P = new D(principal.toString());
  if (annualRateBps === 0) return toCentavos(P.div(tenorMonths));
  const r = new D(annualRateBps).div(10000).div(12);
  const factor = new D(1).minus(r.plus(1).pow(-tenorMonths));
  return toCentavos(P.mul(r).div(factor));
}

export function amortize(principal: bigint, annualRateBps: number, tenorMonths: number): AmortSchedule {
  const instalment = monthlyInstalment(principal, annualRateBps, tenorMonths);
  const r = new D(annualRateBps).div(10000).div(12);
  let balance = principal;
  let totalInterest = 0n;
  const lines: AmortLine[] = [];
  for (let seq = 1; seq <= tenorMonths; seq++) {
    const interest = toCentavos(new D(balance.toString()).mul(r));
    const isLast = seq === tenorMonths;
    let principalPart = isLast ? balance : instalment - interest;
    if (principalPart > balance) principalPart = balance;
    balance -= principalPart;
    totalInterest += interest;
    lines.push({ seq, principal: principalPart, interest, total: principalPart + interest, balanceAfter: balance });
  }
  return { instalment, totalInterest, lines };
}

function assertInputs(principal: bigint, bps: number, n: number) {
  if (principal <= 0n) throw new RangeError('principal must be positive');
  if (!Number.isInteger(bps) || bps < 0) throw new RangeError('annualRateBps must be a non-negative integer');
  if (!Number.isInteger(n) || n < 1) throw new RangeError('tenorMonths must be a positive integer');
}
