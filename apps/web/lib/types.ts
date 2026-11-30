export type Status =
  | 'DRAFT' | 'SUBMITTED' | 'AUTO_APPROVED' | 'AUTO_DECLINED' | 'REFERRED' | 'RECOMMENDED' | 'ESCALATED'
  | 'APPROVED' | 'DECLINED' | 'OFFER_ACCEPTED' | 'BOOKING_PENDING' | 'BOOKED' | 'DISBURSED' | 'WITHDRAWN';

export interface Applicant { id: string; fullName: string; dateOfBirth: string; monthlyIncomeCentavos: string; employer: string; employmentMonths: number }
export interface Product { id: string; code: string; name: string; minAmountCentavos: string; maxAmountCentavos: string; minTenorMonths: number; maxTenorMonths: number; annualRateBps: number; autoApproveLimitCentavos: string }
export interface Application { consentVersion: string | null; consentGivenAt: string | null; id: string; reference: string; applicant: Applicant; product: Product; amountCentavos: string; tenorMonths: number; purpose: string; status: Status; createdAt: string; updatedAt: string }
export interface Decision {
  id: string; rulesetVersion: string; scorecardVersion: string; inputs: Record<string, unknown>;
  ruleResults: Array<{ code: string; name: string; outcome: 'PASS' | 'FAIL' | 'REFER'; detail: string }>;
  score: number | null; grade: string | null; outcome: 'AUTO_APPROVE' | 'REFER' | 'AUTO_DECLINE';
  reasonCodes: Array<{ code: string; text: string }>; createdAt: string;
}
export interface Person { id: string; name: string; role: string }
export interface Recommendation { id: string; action: 'APPROVE' | 'DECLINE' | 'COUNTER_OFFER'; counterAmountCentavos: string | null; counterTenorMonths: number | null; overrideReasonCode: string | null; note: string | null; preparedBy: Person; createdAt: string }
export interface Approval { id: string; decision: 'APPROVED' | 'DECLINED' | 'ESCALATED'; approvedAmountCentavos: string; approvedTenorMonths: number; decidedBy: Person; createdAt: string }
export interface Activity { id: string; actorLabel: string; action: string; fromStatus: string | null; toStatus: string | null; payload: Record<string, unknown>; createdAt: string }
export interface CaseDetail { application: Application; decisions: Decision[]; recommendations: Recommendation[]; approvals: Approval[]; activity: Activity[] }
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
