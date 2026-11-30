export type Status =
  | 'DRAFT' | 'SUBMITTED' | 'AUTO_APPROVED' | 'AUTO_DECLINED' | 'REFERRED' | 'INFO_REQUESTED' | 'RECOMMENDED' | 'ESCALATED'
  | 'APPROVED' | 'DECLINED' | 'OFFER_ACCEPTED' | 'COMMITTEE_REVIEW' | 'BOOKING_PENDING' | 'BOOKED' | 'DISBURSED' | 'WITHDRAWN';

export interface Applicant { id: string; fullName: string; dateOfBirth: string; monthlyIncomeCentavos: string; employer: string; employmentMonths: number }
export interface Product { id: string; code: string; name: string; minAmountCentavos: string; maxAmountCentavos: string; minTenorMonths: number; maxTenorMonths: number; annualRateBps: number; autoApproveLimitCentavos: string; secured: boolean }
export type Channel = 'STAFF' | 'BRANCH' | 'INTAKE' | 'MOBILE';
/** Where a case was captured, as staff see it. MOBILE = the borrower requested it in the customer app. */
export const CHANNEL_LABEL: Record<Channel, string> = { STAFF: 'Staff-captured', BRANCH: 'Branch-assisted', INTAKE: 'Email or file intake', MOBILE: 'Customer app' };
export interface Application { channel: Channel; rulesetVersion: string; verifiedIncomeCentavos: string | null; referredAt: string | null; consentVersion: string | null; consentGivenAt: string | null; id: string; reference: string; applicant: Applicant; product: Product; amountCentavos: string; tenorMonths: number; purpose: string; status: Status; createdAt: string; updatedAt: string }
export interface Decision {
  id: string; rulesetVersion: string; scorecardVersion: string; inputs: Record<string, unknown>;
  ruleResults: Array<{ code: string; name: string; outcome: 'PASS' | 'FAIL' | 'REFER'; detail: string }>;
  score: number | null; grade: string | null; outcome: 'AUTO_APPROVE' | 'REFER' | 'AUTO_DECLINE';
  reasonCodes: Array<{ code: string; text: string }>; createdAt: string;
  shadow: { version: string; outcome: string; score: number | null; reasonCodes: string[] } | null;
}
export interface Person { id: string; name: string; role: string }
export interface Recommendation { id: string; action: 'APPROVE' | 'DECLINE' | 'COUNTER_OFFER'; counterAmountCentavos: string | null; counterTenorMonths: number | null; overrideReasonCode: string | null; note: string | null; preparedBy: Person; createdAt: string }
export interface Approval { id: string; decision: 'APPROVED' | 'DECLINED' | 'ESCALATED'; approvedAmountCentavos: string; approvedTenorMonths: number; decidedBy: Person; createdAt: string }
export interface Activity { id: string; actorId: string | null; actorLabel: string; action: string; fromStatus: string | null; toStatus: string | null; payload: Record<string, unknown>; createdAt: string }
export interface StatementAnalysis { months: number; averageMonthlyCreditsCentavos: string; verifiedMonthlyIncomeCentavos: string; matchesDeclared: boolean; source: string }
export interface InformationRequest { id: string; item: string; months: number; status: 'OPEN' | 'RECEIVED'; analysis: StatementAnalysis | null; requestedBy: Person; requestedAt: string; receivedAt: string | null }
export interface Escalation { id: string; applicationId: string; reasonCodes: Array<{ code: string; text: string }>; watchlist: string[]; status: 'OPEN' | 'REVIEWED'; reviewNote: string | null; reviewedBy: Person | null; reviewedAt: string | null; createdAt: string; reference?: string; applicant?: string }
export interface CaseDetail { application: Application; decisions: Decision[]; recommendations: Recommendation[]; approvals: Approval[]; activity: Activity[]; informationRequests: InformationRequest[]; escalation: Escalation | null; documents: DocumentExtraction[] }
export interface DocumentExtraction { id: string; documentType: 'PAYSLIP'; extraction: { monthlyIncomeCentavos: string; employer: string; confidence: number; source: string }; mismatch: boolean; capturedBy: Person; createdAt: string }
export interface ScheduleLine { seq: number; dueDate: string; principalCentavos: string; interestCentavos: string; totalCentavos: string }
export interface LoanAccount { id: string; accountNumber: string; principalCentavos: string; totalInterestCentavos: string; annualRateBps: number; tenorMonths: number }
export interface Disbursement { id: string; amountCentavos: string; reference: string; destination: string; createdAt: string }
export interface Reconciliation { status: Status; allOk: boolean; checks: Array<{ check: string; ok: boolean; detail: string }> }

export const OVERRIDE_REASONS: Record<string, string> = {
  VERIFIED_INCOME_HIGHER: 'Verified income is higher than declared',
  BUREAU_DATA_ERROR: 'Bureau data shown to be wrong',
  EXISTING_RELATIONSHIP: 'Long, clean banking relationship',
  REDUCED_EXPOSURE: 'Counter-offer reduces the exposure',
  OTHER: 'Other (note required)',
};

export interface Disclosure { disclosureVersion: string; principalCentavos: string; tenorMonths: number; annualRateBps: number; instalmentCentavos: string; totalInterestCentavos: string; totalRepayableCentavos: string; effectiveAnnualRateBps: number }
export interface SignedOffer extends Disclosure { id: string; envelopeId: string; signedAt: string; documentHash: string; sentBy: Person }
export type OfferView = { signed: false; disclosure: Disclosure } | { signed: true; offer: SignedOffer };
export interface Checklist { allOk: boolean; items: Array<{ item: string; ok: boolean; detail: string }> }

/** Review SLA for referred cases: 1 business day (PRD §3), simplified to 24 hours from referral. */
export const REVIEW_SLA_MS = 24 * 60 * 60 * 1000;
export function slaState(referredAt: string | null, status: Status, now = Date.now()) {
  if (!referredAt || !['REFERRED', 'INFO_REQUESTED', 'RECOMMENDED', 'ESCALATED'].includes(status)) return null;
  const left = new Date(referredAt).getTime() + REVIEW_SLA_MS - now;
  const h = Math.floor(Math.abs(left) / 3_600_000), m = Math.floor((Math.abs(left) % 3_600_000) / 60_000);
  return { breached: left < 0, warn: left >= 0 && left < 4 * 3_600_000, label: left < 0 ? `SLA breached by ${h}h ${m}m` : `${h}h ${m}m left` };
}

export interface RulesetParams { version: string; ageMin: number; ageMax: number; dtiCapBps: number; thinFileTradelines: number; approveFrom: number; referFrom: number; incomeMismatchBps: number; ltvCapBps?: number }
export interface Ruleset { id: string; version: string; params: RulesetParams; status: 'DRAFT' | 'PENDING_APPROVAL' | 'SHADOW' | 'LIVE' | 'RETIRED' | 'REJECTED'; notes: string; testReport: { total: number; changed: number; unchanged: number; transitions: Record<string, number>; samples: Array<{ reference: string; from: string; to: string }> } | null; createdBy: Person | null; approvedBy: Person | null; approvedAt: string | null; createdAt: string }
export interface ConfigEvent { id: string; action: string; actorLabel: string; payload: Record<string, unknown>; createdAt: string }
