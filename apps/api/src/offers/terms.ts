import { ConflictException } from '@nestjs/common';
import { createHash } from 'crypto';
import Decimal from 'decimal.js';
import { EntityManager } from 'typeorm';
import { Application, Approval, DecisionRecord } from '../entities';
import { amortize } from '../money/amortization';

export const DISCLOSURE_VERSION = 'disclosure-v1';
export const CONSENT_VERSION = 'consent-v1';

/** Approved terms: an auto-approved loan keeps the request; a referred loan takes its latest approval. */
export async function approvedTerms(m: EntityManager, app: Application) {
  const a = await m.findOne(Approval, { where: { application: { id: app.id }, decision: 'APPROVED' }, order: { createdAt: 'DESC' } });
  return a ? { principalCentavos: a.approvedAmountCentavos, tenorMonths: a.approvedTenorMonths } : { principalCentavos: app.amountCentavos, tenorMonths: app.tenorMonths };
}

/** The rate the automated decision (and its DTI check) used, from the stored decision inputs. */
export async function decidedRateBps(m: EntityManager, id: string): Promise<number> {
  const d = await m.findOneOrFail(DecisionRecord, { where: { application: { id } }, order: { createdAt: 'DESC' } });
  const bps = (d.inputs as { annualRateBps?: unknown }).annualRateBps;
  if (typeof bps !== 'number' || !Number.isInteger(bps)) throw new ConflictException('Decision record has no rate; cannot continue');
  return bps;
}

export interface Disclosure {
  disclosureVersion: string; principalCentavos: string; tenorMonths: number; annualRateBps: number;
  instalmentCentavos: string; totalInterestCentavos: string; totalRepayableCentavos: string; effectiveAnnualRateBps: number;
}

/** Truth-in-Lending style disclosure computed from the same schedule the core will produce. */
export function disclose(principalCentavos: string, tenorMonths: number, annualRateBps: number): Disclosure {
  const s = amortize(BigInt(principalCentavos), annualRateBps, tenorMonths);
  const r = new Decimal(annualRateBps).div(120000);
  const ear = r.plus(1).pow(12).minus(1).mul(10000).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  return {
    disclosureVersion: DISCLOSURE_VERSION, principalCentavos, tenorMonths, annualRateBps,
    instalmentCentavos: s.instalment.toString(), totalInterestCentavos: s.totalInterest.toString(),
    totalRepayableCentavos: (BigInt(principalCentavos) + s.totalInterest).toString(), effectiveAnnualRateBps: ear,
  };
}

/** Hash of the exact disclosure the borrower signs; any change to the terms changes the hash. */
export function disclosureHash(applicationId: string, d: Disclosure): string {
  return createHash('sha256').update(JSON.stringify({ applicationId, ...d })).digest('hex');
}
