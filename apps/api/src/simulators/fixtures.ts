/** SIMULATED provider data, keyed by Applicant.simProfile. Synthetic only. */
export const BUREAU_FIXTURES: Record<string, { bureauScore: number; tradelines: number; existingDefault: boolean; monthlyDebtPesos: number }> = {
  prime: { bureauScore: 702, tradelines: 8, existingDefault: false, monthlyDebtPesos: 8_000 },
  'thin-file': { bureauScore: 642, tradelines: 1, existingDefault: false, monthlyDebtPesos: 3_000 },
  'sanctions-hit': { bureauScore: 700, tradelines: 5, existingDefault: false, monthlyDebtPesos: 5_000 },
  'high-dti': { bureauScore: 690, tradelines: 6, existingDefault: false, monthlyDebtPesos: 31_000 },
  'income-mismatch': { bureauScore: 720, tradelines: 8, existingDefault: false, monthlyDebtPesos: 6_000 },
};
export const SANCTIONED_PROFILES = new Set(['sanctions-hit']);

/** SIMULATED bank-statement analysis: average monthly credits per profile, in pesos. */
export const STATEMENT_FIXTURES: Record<string, { averageMonthlyCreditsPesos: number; verifiedMonthlyIncomePesos: number }> = {
  prime: { averageMonthlyCreditsPesos: 88_000, verifiedMonthlyIncomePesos: 85_000 },
  'thin-file': { averageMonthlyCreditsPesos: 47_500, verifiedMonthlyIncomePesos: 46_000 },
  'sanctions-hit': { averageMonthlyCreditsPesos: 61_000, verifiedMonthlyIncomePesos: 60_000 },
  'high-dti': { averageMonthlyCreditsPesos: 52_000, verifiedMonthlyIncomePesos: 51_000 },
  'income-mismatch': { averageMonthlyCreditsPesos: 59_000, verifiedMonthlyIncomePesos: 58_000 },
};

/** SIMULATED payslip OCR: what the scanned payslip says, per profile. Others match their declared income. */
export const PAYSLIP_FIXTURES: Record<string, { monthlyIncomePesos: number; confidence: number }> = {
  'income-mismatch': { monthlyIncomePesos: 58_000, confidence: 94 },
};
