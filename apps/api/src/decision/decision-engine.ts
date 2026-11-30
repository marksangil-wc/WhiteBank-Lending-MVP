import Decimal from 'decimal.js';
import { monthlyInstalment } from '../money/amortization';

export const SCORECARD_VERSION = 'scorecard-v2'; // v2: grade bands aligned with the PRD (612 = C)

/**
 * Policy thresholds as a versioned parameter set (PRD F8, DEC-001). Credit risk changes them through a
 * draft → test → second-user approval flow; every decision stores the exact set it ran with.
 */
export interface RulesetParams {
  version: string;
  ageMin: number;
  ageMax: number;
  dtiCapBps: number;            // 4000 = 40%
  thinFileTradelines: number;   // fewer than this = thin file
  approveFrom: number;          // score ≥ this auto-approves
  referFrom: number;            // score ≥ this (and < approveFrom) refers; below declines
  incomeMismatchBps: number;    // verified vs declared income difference that refers, 1000 = 10%
  /**
   * Loan-to-value cap for secured products, 8000 = 80% (PRD F5). Rulesets stored before it existed have no value,
   * and then no LTV rule runs, so their decisions reproduce unchanged.
   */
  ltvCapBps?: number;
}

export const RULESET_V1: RulesetParams = {
  version: 'ruleset-v1', ageMin: 21, ageMax: 65, dtiCapBps: 4000, thinFileTradelines: 3, approveFrom: 700, referFrom: 600, incomeMismatchBps: 1000, ltvCapBps: 8000,
};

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
  /** Income staff confirmed from the payslip (PRD F3); DTI uses it. It can't exceed the payslip reading. */
  verifiedIncomeCentavos?: string | null;
  /** What OCR read from the payslip. The income-mismatch rule compares this (not the typed figure) with declared income. */
  payslipIncomeCentavos?: string | null;
  /** Product kill switch (PRD F8): every case goes to manual review, except hard policy declines. */
  automationPaused?: boolean;
  /** Secured product (PRD F5): the LTV rule compares the amount with the appraised collateral value. */
  secured?: boolean;
  appraisedValueCentavos?: string | null;
  /** The ruleset the decision ran with, so it can be reproduced after thresholds change. */
  ruleset?: RulesetParams;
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
  AGE_OUT_OF_RANGE: 'Applicant age is outside the policy age range.',
  SANCTIONS_MATCH: 'Applicant matched a sanctions or watchlist screen.',
  DTI_ABOVE_CAP: 'Monthly debt payments would exceed the debt-to-income cap.',
  INCOME_MISMATCH: 'Declared income differs from the verified payslip income.',
  AUTOMATION_PAUSED: 'Automatic decisions are paused for this product; sent to manual review.',
  EXISTING_DEFAULT: 'Applicant has an existing loan in default.',
  BUREAU_UNAVAILABLE: 'Credit bureau did not respond; sent to manual review instead of declining.',
  AML_UNAVAILABLE: 'Sanctions screening did not respond; sent to manual review.',
  THIN_FILE: 'Credit history is too short to decide automatically.',
  ABOVE_AUTO_LIMIT: 'Amount is above the automatic approval limit.',
  SCORE_IN_REFER_BAND: 'Credit score requires a manual review.',
  LTV_ABOVE_CAP: 'Loan amount is above the loan-to-value cap for the appraised collateral.',
  SCORE_BELOW_CUTOFF: 'Credit score is below the minimum for this product.',
};

/** Policy declines a human can never override, and the kill switch never softens. */
export const HARD_DECLINES = new Set(['SANCTIONS_MATCH', 'AGE_OUT_OF_RANGE']);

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
export function decide(input: DecisionInputs, params: RulesetParams = input.ruleset ?? RULESET_V1): DecisionResult {
  const result = evaluate(input, params);
  if (!input.automationPaused) return result;
  // Already referred: show that automation is paused in the rule table (reason codes unchanged, so it reproduces).
  if (result.outcome === 'REFER') {
    return { ...result, ruleResults: [...result.ruleResults, { code: 'KILL_SWITCH', name: 'Automatic decisions enabled', outcome: 'REFER', detail: 'Paused (case was referred anyway)' }] };
  }
  if (result.reasonCodes.some((r) => HARD_DECLINES.has(r.code))) return result;
  return {
    ...result, outcome: 'REFER',
    ruleResults: [...result.ruleResults, { code: 'KILL_SWITCH', name: 'Automatic decisions enabled', outcome: 'REFER', detail: `Would have been ${result.outcome}` }],
    reasonCodes: [...result.reasonCodes, { code: 'AUTOMATION_PAUSED', text: REASONS.AUTOMATION_PAUSED }],
  };
}

function evaluate(input: DecisionInputs, params: RulesetParams): DecisionResult {
  const rules: RuleResult[] = [];
  const knockouts: string[] = [];
  const referrals: string[] = [];
  const dtiCap = new Decimal(params.dtiCapBps).div(10000);

  const age = ageOn(input.dateOfBirth, input.asOfDate);
  const ageOk = age >= params.ageMin && age <= params.ageMax;
  rules.push({ code: 'AGE', name: `Age ${params.ageMin}–${params.ageMax}`, outcome: ageOk ? 'PASS' : 'FAIL', detail: `Age ${age}` });
  if (!ageOk) knockouts.push('AGE_OUT_OF_RANGE');

  if ('unavailable' in input.aml) {
    rules.push({ code: 'SANCTIONS', name: 'No sanctions or watchlist match', outcome: 'REFER', detail: `Screening unavailable (${input.aml.unavailable})` });
    referrals.push('AML_UNAVAILABLE');
  } else {
    const hit = input.aml.sanctionsHit;
    rules.push({ code: 'SANCTIONS', name: 'No sanctions or watchlist match', outcome: hit ? 'FAIL' : 'PASS', detail: hit ? `Matched ${input.aml.watchlist.join(', ')}` : 'No match' });
    if (hit) knockouts.push('SANCTIONS_MATCH');
  }

  const declared = new Decimal(input.monthlyIncomeCentavos);
  const verified = input.verifiedIncomeCentavos ? new Decimal(input.verifiedIncomeCentavos) : null;
  const payslip = input.payslipIncomeCentavos ? new Decimal(input.payslipIncomeCentavos) : null;
  const income = verified ?? payslip ?? declared;
  // Records from before payslipIncomeCentavos existed compared the verified figure; keep that so they reproduce.
  const evidence = payslip ?? verified;
  if (evidence) {
    const gap = declared.isZero() ? new Decimal(1) : evidence.minus(declared).abs().div(declared);
    const mismatch = gap.gt(new Decimal(params.incomeMismatchBps).div(10000));
    rules.push({ code: 'INCOME', name: 'Declared income matches payslip', outcome: mismatch ? 'REFER' : 'PASS', detail: `Payslip differs by ${gap.mul(100).toDecimalPlaces(1, Decimal.ROUND_UP).toFixed(1)}%` });
    if (mismatch) referrals.push('INCOME_MISMATCH');
  }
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
    const dtiOk = dti.lte(dtiCap);
    rules.push({ code: 'DTI', name: `Debt-to-income cap ${params.dtiCapBps / 100}%`, outcome: dtiOk ? 'PASS' : 'FAIL', detail: `DTI ${dti.mul(100).toDecimalPlaces(2, Decimal.ROUND_UP).toFixed(2)}% incl. new instalment` });
    if (!dtiOk) knockouts.push('DTI_ABOVE_CAP');

    const thin = b.tradelines < params.thinFileTradelines;
    rules.push({ code: 'FILE', name: 'Bureau file sufficient', outcome: thin ? 'REFER' : 'PASS', detail: `${b.tradelines} tradelines` });
    if (thin) referrals.push('THIN_FILE');
  }

  const aboveLimit = BigInt(input.amountCentavos) > BigInt(input.autoApproveLimitCentavos);
  rules.push({ code: 'AUTO_LIMIT', name: 'Amount within auto-approval limit', outcome: aboveLimit ? 'REFER' : 'PASS', detail: aboveLimit ? 'Above limit' : 'Within limit' });
  if (aboveLimit) referrals.push('ABOVE_AUTO_LIMIT');

  const ltv = ltvRule(input, params);
  if (ltv) {
    rules.push(ltv);
    if (ltv.outcome === 'REFER') referrals.push('LTV_ABOVE_CAP');
  }

  const reasons = (codes: string[]) => codes.map((code) => ({ code, text: REASONS[code] }));
  const base = { rulesetVersion: params.version, scorecardVersion: SCORECARD_VERSION, ruleResults: rules };

  if (knockouts.length) return { ...base, score: null, grade: null, outcome: 'AUTO_DECLINE', reasonCodes: reasons(knockouts) };
  if ('unavailable' in input.bureau) return { ...base, score: null, grade: null, outcome: 'REFER', reasonCodes: reasons(referrals) };

  const score = scorecard(input.bureau, input.employmentMonths, dti!, params.thinFileTradelines);
  const grade = gradeFor(score);
  if (score < params.referFrom) return { ...base, score, grade, outcome: 'AUTO_DECLINE', reasonCodes: reasons(['SCORE_BELOW_CUTOFF']) };
  if (score < params.approveFrom) referrals.push('SCORE_IN_REFER_BAND');
  if (referrals.length) return { ...base, score, grade, outcome: 'REFER', reasonCodes: reasons(referrals) };
  return { ...base, score, grade, outcome: 'AUTO_APPROVE', reasonCodes: [] };
}

/** Scorecard: bureau score adjusted by tenure, DTI and file depth. Integer points only. */
export function scorecard(b: { bureauScore: number; tradelines: number }, employmentMonths: number, dti: Decimal, thinFileTradelines = RULESET_V1.thinFileTradelines): number {
  let s = b.bureauScore;
  if (employmentMonths >= 24) s += 20; else if (employmentMonths < 12) s -= 20;
  if (dti.lt('0.20')) s += 20; else if (dti.gt('0.30')) s -= 20;
  if (b.tradelines < thinFileTradelines) s -= 30;
  return s;
}

/**
 * LTV = amount ÷ appraised value, for secured products when the ruleset has a cap. Exactly at the cap passes.
 * The detail rounds up to 0.1%, so 80.36% shows as 80.4% and never looks like it passed.
 */
export function ltvRule(input: DecisionInputs, params: RulesetParams): RuleResult | null {
  if (!input.secured || params.ltvCapBps === undefined) return null;
  const cap = `${new Decimal(params.ltvCapBps).div(100).toString()}%`;
  if (!input.appraisedValueCentavos || BigInt(input.appraisedValueCentavos) <= 0n) {
    return { code: 'LTV', name: `Loan-to-value cap ${cap}`, outcome: 'REFER', detail: 'No appraised value' };
  }
  const ltv = new Decimal(input.amountCentavos).div(input.appraisedValueCentavos);
  const above = ltv.gt(new Decimal(params.ltvCapBps).div(10000));
  return { code: 'LTV', name: `Loan-to-value cap ${cap}`, outcome: above ? 'REFER' : 'PASS', detail: `LTV ${ltv.mul(100).toDecimalPlaces(1, Decimal.ROUND_UP).toFixed(1)}% of appraised value` };
}
