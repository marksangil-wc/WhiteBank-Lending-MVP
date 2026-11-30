import Decimal from 'decimal.js';
import { monthlyInstalment } from '../money/amortization';

export const RULESET_VERSION = 'ruleset-v1';
export const SCORECARD_VERSION = 'scorecard-v2'; // v2: grade bands aligned with the PRD (612 = C)

/** Everything the engine reads. Stored verbatim on the DecisionRecord so the outcome can be reproduced. */
export interface DecisionInputs {
  asOfDate: string;               // YYYY-MM-DD, fixes the age calculation
  dateOfBirth: string;
  monthlyIncomeCentavos: string;
  employmentMonths: number;
  amountCentavos: string;
  tenorMonths: number;
  annualRateBps: number;
  autoApproveLimitCentavos: string;
  bureau: { bureauScore: number; tradelines: number; existingDefault: boolean; monthlyDebtCentavos: string } | { unavailable: string };
  aml: { sanctionsHit: boolean; watchlist: string[] } | { unavailable: string };
}

export type RuleOutcome = 'PASS' | 'FAIL' | 'REFER';
export interface RuleResult { code: string; name: string; outcome: RuleOutcome; detail: string }
export interface ReasonCode { code: string; text: string }
export type DecisionOutcome = 'AUTO_APPROVE' | 'REFER' | 'AUTO_DECLINE';

export interface DecisionResult {
  rulesetVersion: string;
  scorecardVersion: string;
  ruleResults: RuleResult[];
  score: number | null;
  grade: string | null;
  outcome: DecisionOutcome;
  reasonCodes: ReasonCode[];
}

/** Borrower-safe reason text. */
export const REASONS: Record<string, string> = {
  AGE_OUT_OF_RANGE: 'Applicant age is outside the 21–65 policy range.',
  SANCTIONS_MATCH: 'Applicant matched a sanctions or watchlist screen.',
  DTI_ABOVE_CAP: 'Monthly debt payments would exceed 40% of income.',
  EXISTING_DEFAULT: 'Applicant has an existing loan in default.',
  BUREAU_UNAVAILABLE: 'Credit bureau did not respond; sent to manual review instead of declining.',
  AML_UNAVAILABLE: 'Sanctions screening did not respond; sent to manual review.',
  THIN_FILE: 'Credit history is too short to decide automatically.',
  ABOVE_AUTO_LIMIT: 'Amount is above the automatic approval limit.',
  SCORE_IN_REFER_BAND: 'Credit score requires a manual review.',
  SCORE_BELOW_CUTOFF: 'Credit score is below the minimum for this product.',
};

const AGE_MIN = 21, AGE_MAX = 65;
const DTI_CAP = new Decimal('0.40');
const THIN_FILE_TRADELINES = 3;
export const BANDS = { approveFrom: 700, referFrom: 600 } as const;

export function ageOn(dob: string, asOf: string): number {
  const [by, bm, bd] = dob.split('-').map(Number);
  const [ay, am, ad] = asOf.split('-').map(Number);
  return ay - by - (am < bm || (am === bm && ad < bd) ? 1 : 0);
}

export function gradeFor(score: number): string {
  if (score >= 740) return 'A';
  if (score >= 680) return 'B';
  if (score >= 600) return 'C';
  if (score >= 550) return 'D';
  return 'E';
}

/**
 * Pure and deterministic: same inputs + same versions → same result.
 * Order: hard policy rules first (cannot be overridden by the score), then scorecard, then bands.
 */
export function decide(input: DecisionInputs): DecisionResult {
  const rules: RuleResult[] = [];
  const knockouts: string[] = [];
  const referrals: string[] = [];

  const age = ageOn(input.dateOfBirth, input.asOfDate);
  const ageOk = age >= AGE_MIN && age <= AGE_MAX;
  rules.push({ code: 'AGE', name: 'Age 21–65', outcome: ageOk ? 'PASS' : 'FAIL', detail: `Age ${age}` });
  if (!ageOk) knockouts.push('AGE_OUT_OF_RANGE');

  if ('unavailable' in input.aml) {
    rules.push({ code: 'SANCTIONS', name: 'No sanctions or watchlist match', outcome: 'REFER', detail: `Screening unavailable (${input.aml.unavailable})` });
    referrals.push('AML_UNAVAILABLE');
  } else {
    const hit = input.aml.sanctionsHit;
    rules.push({ code: 'SANCTIONS', name: 'No sanctions or watchlist match', outcome: hit ? 'FAIL' : 'PASS', detail: hit ? `Matched ${input.aml.watchlist.join(', ')}` : 'No match' });
    if (hit) knockouts.push('SANCTIONS_MATCH');
  }

  const income = new Decimal(input.monthlyIncomeCentavos);
  const instalment = monthlyInstalment(BigInt(input.amountCentavos), input.annualRateBps, input.tenorMonths);
  let dti: Decimal | null = null;

  if ('unavailable' in input.bureau) {
    rules.push({ code: 'BUREAU', name: 'Bureau file available', outcome: 'REFER', detail: `Bureau unavailable (${input.bureau.unavailable})` });
    referrals.push('BUREAU_UNAVAILABLE');
  } else {
    const b = input.bureau;
    rules.push({ code: 'DEFAULT', name: 'No existing default', outcome: b.existingDefault ? 'FAIL' : 'PASS', detail: b.existingDefault ? 'Default on file' : 'None' });
    if (b.existingDefault) knockouts.push('EXISTING_DEFAULT');

    dti = income.isZero() ? new Decimal(1) : new Decimal(b.monthlyDebtCentavos).plus(instalment.toString()).div(income);
    const dtiOk = dti.lte(DTI_CAP);
    rules.push({ code: 'DTI', name: 'Debt-to-income cap 40%', outcome: dtiOk ? 'PASS' : 'FAIL', detail: `DTI ${dti.mul(100).toDecimalPlaces(2, Decimal.ROUND_UP).toFixed(2)}% incl. new instalment` });
    if (!dtiOk) knockouts.push('DTI_ABOVE_CAP');

    const thin = b.tradelines < THIN_FILE_TRADELINES;
    rules.push({ code: 'FILE', name: 'Bureau file sufficient', outcome: thin ? 'REFER' : 'PASS', detail: `${b.tradelines} tradelines` });
    if (thin) referrals.push('THIN_FILE');
  }

  const aboveLimit = BigInt(input.amountCentavos) > BigInt(input.autoApproveLimitCentavos);
  rules.push({ code: 'AUTO_LIMIT', name: 'Amount within auto-approval limit', outcome: aboveLimit ? 'REFER' : 'PASS', detail: aboveLimit ? 'Above limit' : 'Within limit' });
  if (aboveLimit) referrals.push('ABOVE_AUTO_LIMIT');

  const reasons = (codes: string[]) => codes.map((code) => ({ code, text: REASONS[code] }));
  const base = { rulesetVersion: RULESET_VERSION, scorecardVersion: SCORECARD_VERSION, ruleResults: rules };

  if (knockouts.length) return { ...base, score: null, grade: null, outcome: 'AUTO_DECLINE', reasonCodes: reasons(knockouts) };
  if ('unavailable' in input.bureau) return { ...base, score: null, grade: null, outcome: 'REFER', reasonCodes: reasons(referrals) };

  const score = scorecard(input.bureau, input.employmentMonths, dti!);
  const grade = gradeFor(score);
  if (score < BANDS.referFrom) return { ...base, score, grade, outcome: 'AUTO_DECLINE', reasonCodes: reasons(['SCORE_BELOW_CUTOFF']) };
  if (score < BANDS.approveFrom) referrals.push('SCORE_IN_REFER_BAND');
  if (referrals.length) return { ...base, score, grade, outcome: 'REFER', reasonCodes: reasons(referrals) };
  return { ...base, score, grade, outcome: 'AUTO_APPROVE', reasonCodes: [] };
}

/** scorecard-v1: bureau score adjusted by tenure, DTI and file depth. Integer points only. */
export function scorecard(b: { bureauScore: number; tradelines: number }, employmentMonths: number, dti: Decimal): number {
  let s = b.bureauScore;
  if (employmentMonths >= 24) s += 20; else if (employmentMonths < 12) s -= 20;
  if (dti.lt('0.20')) s += 20; else if (dti.gt('0.30')) s -= 20;
  if (b.tradelines < THIN_FILE_TRADELINES) s -= 30;
  return s;
}
