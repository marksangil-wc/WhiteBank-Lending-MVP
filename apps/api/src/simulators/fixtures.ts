/** SIMULATED provider data, keyed by Applicant.simProfile. Synthetic only. */
export const BUREAU_FIXTURES: Record<string, { bureauScore: number; tradelines: number; existingDefault: boolean; monthlyDebtPesos: number }> = {
  prime: { bureauScore: 742, tradelines: 8, existingDefault: false, monthlyDebtPesos: 8_000 },
  'thin-file': { bureauScore: 655, tradelines: 1, existingDefault: false, monthlyDebtPesos: 3_000 },
  'sanctions-hit': { bureauScore: 700, tradelines: 5, existingDefault: false, monthlyDebtPesos: 5_000 },
  'high-dti': { bureauScore: 690, tradelines: 6, existingDefault: false, monthlyDebtPesos: 31_000 },
};
export const SANCTIONED_PROFILES = new Set(['sanctions-hit']);
