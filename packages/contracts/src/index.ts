/**
 * Ports for every external service. Each one is SIMULATED in this MVP; a real
 * provider replaces the adapter without touching workflow or decision logic.
 */
export type SimulationMode = 'ok' | 'outage' | 'timeout';

export class ProviderUnavailableError extends Error {
  constructor(public readonly provider: string, public readonly mode: Exclude<SimulationMode, 'ok'>) {
    super(`${provider} unavailable (${mode})`);
  }
}

export interface BureauReport {
  bureauScore: number;          // 300–850
  tradelines: number;           // < 3 = thin file
  existingDefault: boolean;
  monthlyDebtCentavos: string;  // bigint as string
  pulledAt: string;             // ISO
  source: 'SIMULATED_BUREAU';
}
export interface BureauPort {
  pull(applicantId: string): Promise<BureauReport>;
}

export interface KycAmlResult {
  sanctionsHit: boolean;
  watchlist: string[];
  source: 'SIMULATED_AML';
}
export interface KycAmlPort {
  screen(applicantId: string): Promise<KycAmlResult>;
}

export interface CoreScheduleLine {
  seq: number; dueDate: string;
  principalCentavos: string; interestCentavos: string; totalCentavos: string;
}
export interface CoreBookingRequest {
  idempotencyKey: string; applicationId: string; customerRef: string;
  principalCentavos: string; annualRateBps: number; tenorMonths: number; firstDueDate: string;
}
export interface CoreBookingResult {
  accountNumber: string; schedule: CoreScheduleLine[]; source: 'SIMULATED_CORE';
}
export interface CoreBankingPort {
  bookLoan(req: CoreBookingRequest): Promise<CoreBookingResult>;
}

export interface DisbursementRequest {
  idempotencyKey: string; accountNumber: string; amountCentavos: string; destination: string;
}
export interface DisbursementResult {
  reference: string; status: 'SENT'; source: 'SIMULATED_DISBURSEMENT';
}
export interface DisbursementPort {
  disburse(req: DisbursementRequest): Promise<DisbursementResult>;
}

export interface ESignatureRequest {
  idempotencyKey: string; applicationId: string; signerName: string;
  /** SHA-256 of the disclosure the borrower signs, so the signature is bound to these exact terms. */
  documentHash: string;
}
export interface ESignatureResult {
  envelopeId: string; signedAt: string; documentHash: string; source: 'SIMULATED_ESIGN';
}
export interface ESignaturePort {
  /** Sends the offer for signature. The simulator signs on the borrower's behalf at once. */
  requestSignature(req: ESignatureRequest): Promise<ESignatureResult>;
}

export interface StatementAnalysis {
  months: number;
  averageMonthlyCreditsCentavos: string;
  verifiedMonthlyIncomeCentavos: string;
  /** Verified income within 10% of what the applicant declared. */
  matchesDeclared: boolean;
  source: 'SIMULATED_STATEMENTS';
}
export interface StatementAnalysisPort {
  /** Analyses bank statements the borrower uploaded (PRD DOC-007). */
  analyse(applicantId: string, months: number): Promise<StatementAnalysis>;
}

export interface PayslipExtraction {
  monthlyIncomeCentavos: string;
  employer: string;
  /** OCR confidence 0–100 */
  confidence: number;
  source: 'SIMULATED_OCR';
}
export interface PayslipOcrPort {
  /** Extracts income from a scanned payslip (PRD DOC-002, F3). */
  extract(applicantId: string): Promise<PayslipExtraction>;
}

export const BUREAU_PORT = Symbol('BUREAU_PORT');
export const OCR_PORT = Symbol('OCR_PORT');
export const STATEMENTS_PORT = Symbol('STATEMENTS_PORT');
export const ESIGN_PORT = Symbol('ESIGN_PORT');
export const KYC_AML_PORT = Symbol('KYC_AML_PORT');
export const CORE_BANKING_PORT = Symbol('CORE_BANKING_PORT');
export const DISBURSEMENT_PORT = Symbol('DISBURSEMENT_PORT');

/** COLLECTOR is reserved for the F7 track. */
export type Role = 'LOAN_OFFICER' | 'BRANCH_OFFICER' | 'APPROVER' | 'LOAN_OPERATIONS' | 'COMPLIANCE' | 'CREDIT_RISK' | 'COLLECTOR';

export type ApplicationStatus =
  | 'DRAFT' | 'SUBMITTED' | 'AUTO_APPROVED' | 'AUTO_DECLINED' | 'REFERRED' | 'INFO_REQUESTED'
  | 'RECOMMENDED' | 'ESCALATED' | 'APPROVED' | 'DECLINED' | 'OFFER_ACCEPTED'
  | 'COMMITTEE_REVIEW' // reserved for the F5 track
  | 'BOOKING_PENDING' | 'BOOKED' | 'DISBURSED' | 'WITHDRAWN';

/** Property appraisal for secured loans (PRD F5, COL). */
export interface AppraisalRequest { applicationId: string; titleNumber: string; address: string }
export interface AppraisalResult {
  appraisedValueCentavos: string;
  appraisedAt: string;          // ISO
  reference: string;
  source: 'SIMULATED_APPRAISAL';
}
export interface AppraisalPort {
  appraise(req: AppraisalRequest): Promise<AppraisalResult>;
}
export const APPRAISAL_PORT = Symbol('APPRAISAL_PORT');

export * from './collections';

/**
 * Identity verification (eKYC): document scan, liveness and face match in a hosted web page.
 * Real adapter: Tencent Cloud eKYC (FaceID, global edition). Simulated adapter when no credentials are set.
 */
export interface IdentityVerificationStart { applicantId: string; redirectUrl: string; extra: string }
export interface IdentityVerificationSession { bizToken: string; verificationUrl: string; source: 'TENCENT_EKYC' | 'SIMULATED_EKYC' }
export interface IdentityVerificationResult {
  /** True only when the provider reports a full pass (Tencent ErrorCode 0). */
  passed: boolean;
  /** Still in progress at the provider: the borrower hasn't finished yet. */
  pending: boolean;
  errorCode: number | null;
  errorMessage: string | null;
  /** Face match score 0–100 from the last attempt, when the provider gives one. */
  similarity: number | null;
  /** Whether the ID document check passed, when the provider ran one. */
  documentPassed: boolean | null;
  attempts: number;
  source: 'TENCENT_EKYC' | 'SIMULATED_EKYC';
}
export interface IdentityVerificationPort {
  start(req: IdentityVerificationStart): Promise<IdentityVerificationSession>;
  result(bizToken: string): Promise<IdentityVerificationResult>;
}
export const IDENTITY_VERIFICATION_PORT = Symbol('IDENTITY_VERIFICATION_PORT');
