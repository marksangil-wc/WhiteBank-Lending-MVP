import type { SimProvider } from './registry-types';

/** Core simulated providers. Tracks add theirs in lib/modules/*. */
export const CORE_SIM_PROVIDERS: SimProvider[] = [
  { key: 'bureau', name: 'Credit bureau', note: 'Outage or timeout at submit → case is referred to manual review, never declined.' },
  { key: 'kycAml', name: 'KYC / AML screening', note: 'Outage or timeout at submit → case is referred.' },
  { key: 'ekyc', name: 'Customer app eKYC (when Tencent keys are not set)', note: 'Outage or timeout → the borrower cannot start or finish identity verification and is asked to try again; no loan request until it passes.' },
  { key: 'ocr', name: 'Payslip OCR', note: 'Outage or timeout when scanning a payslip → nothing stored; scan again.' },
  { key: 'statements', name: 'Bank-statement analysis', note: 'Outage or timeout when recording documents → the request stays open; retry.' },
  { key: 'esign', name: 'E-signature', note: 'Outage → offer not signed, case unchanged. Timeout → signed but the reply is lost; a retry records the same envelope once.' },
  { key: 'core', name: 'Core banking', note: 'Outage → nothing booked. Timeout → booked in the core but the reply is lost. Retry is safe either way.' },
  { key: 'disbursement', name: 'Disbursement', note: 'Timeout → payment sent but the reply is lost. Retry pays out once.' },
];
