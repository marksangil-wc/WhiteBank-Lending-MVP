import type { ApplicationStatus } from '@whitebank/contracts';

/**
 * How a case looks to the borrower in the customer app. Internal detail (scores, rule results, reason codes,
 * staff names) never leaves the bank; the borrower sees a plain stage, a step tracker and dated milestones.
 */
export type CustomerStage =
  | 'RECEIVED' | 'CHECKING' | 'UNDER_REVIEW' | 'DOCUMENTS_NEEDED' | 'APPROVED' | 'NOT_APPROVED'
  | 'OFFER_SIGNED' | 'PREPARING_LOAN' | 'DISBURSED' | 'WITHDRAWN';

export const STEPS = [
  { key: 'RECEIVED', label: 'Request received' },
  { key: 'CHECKING', label: 'Credit check' },
  { key: 'REVIEW', label: 'Review' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'OFFER', label: 'Offer signed' },
  { key: 'BOOKING', label: 'Loan set up' },
  { key: 'DISBURSED', label: 'Disbursed' },
] as const;

/** Stage, and the step it sits on (0-based index into STEPS). */
const STATUS_STAGE: Record<ApplicationStatus, { stage: CustomerStage; step: number }> = {
  DRAFT: { stage: 'RECEIVED', step: 0 },
  SUBMITTED: { stage: 'CHECKING', step: 1 },
  REFERRED: { stage: 'UNDER_REVIEW', step: 2 },
  RECOMMENDED: { stage: 'UNDER_REVIEW', step: 2 },
  ESCALATED: { stage: 'UNDER_REVIEW', step: 2 },
  COMMITTEE_REVIEW: { stage: 'UNDER_REVIEW', step: 2 },
  INFO_REQUESTED: { stage: 'DOCUMENTS_NEEDED', step: 2 },
  AUTO_APPROVED: { stage: 'APPROVED', step: 3 },
  APPROVED: { stage: 'APPROVED', step: 3 },
  AUTO_DECLINED: { stage: 'NOT_APPROVED', step: 1 },
  DECLINED: { stage: 'NOT_APPROVED', step: 2 },
  OFFER_ACCEPTED: { stage: 'OFFER_SIGNED', step: 4 },
  BOOKING_PENDING: { stage: 'PREPARING_LOAN', step: 5 },
  BOOKED: { stage: 'PREPARING_LOAN', step: 5 },
  DISBURSED: { stage: 'DISBURSED', step: 6 },
  WITHDRAWN: { stage: 'WITHDRAWN', step: 0 },
};

export const STAGE_LABEL: Record<CustomerStage, string> = {
  RECEIVED: 'Received', CHECKING: 'Checking', UNDER_REVIEW: 'Under review', DOCUMENTS_NEEDED: 'Documents needed',
  APPROVED: 'Approved', NOT_APPROVED: 'Not approved', OFFER_SIGNED: 'Offer signed', PREPARING_LOAN: 'Preparing loan',
  DISBURSED: 'Disbursed', WITHDRAWN: 'Withdrawn',
};

export const STAGE_DESCRIPTION: Record<CustomerStage, string> = {
  RECEIVED: 'We have your request. A loan officer will check your details and start the credit check.',
  CHECKING: 'We are running the credit, sanctions and identity checks you consented to.',
  UNDER_REVIEW: 'Our loan team is reviewing your request. This usually takes up to one business day.',
  DOCUMENTS_NEEDED: 'We need more documents from you. Your loan officer will contact you with what to send.',
  APPROVED: 'Approved. Your loan officer will send you the loan offer to sign.',
  NOT_APPROVED: 'We could not approve this request. Your loan officer can explain the reasons.',
  OFFER_SIGNED: 'You signed the loan offer. We are getting your loan ready.',
  PREPARING_LOAN: 'We are setting up your loan account and preparing the payout.',
  DISBURSED: 'The money has been sent to your account.',
  WITHDRAWN: 'This request was withdrawn.',
};

const TIMELINE_LABEL: Record<CustomerStage, string> = {
  RECEIVED: 'Request received', CHECKING: 'Credit check started', UNDER_REVIEW: 'Being reviewed by our loan team',
  DOCUMENTS_NEEDED: 'We asked for more documents', APPROVED: 'Approved', NOT_APPROVED: 'Not approved',
  OFFER_SIGNED: 'Loan offer signed', PREPARING_LOAN: 'Setting up your loan account', DISBURSED: 'Money sent to your account',
  WITHDRAWN: 'Request withdrawn',
};

export function stageOf(status: ApplicationStatus): CustomerStage {
  return STATUS_STAGE[status].stage;
}

type StepState = 'done' | 'current' | 'todo' | 'stopped';

/**
 * Step tracker. A declined or withdrawn case stops on the step it reached; a withdrawn case uses the status
 * it was withdrawn from (`withdrawnFrom`). A disbursed case has every step done.
 */
export function stepsFor(status: ApplicationStatus, withdrawnFrom?: ApplicationStatus | null): Array<{ key: string; label: string; state: StepState }> {
  const stage = stageOf(status);
  const stopped = stage === 'NOT_APPROVED' || stage === 'WITHDRAWN';
  const at = status === 'WITHDRAWN' ? (withdrawnFrom ? STATUS_STAGE[withdrawnFrom].step : 0) : STATUS_STAGE[status].step;
  return STEPS.map((s, i) => ({
    key: s.key, label: s.label,
    state: i < at ? 'done' : i > at ? 'todo' : stopped ? 'stopped' : status === 'DISBURSED' ? 'done' : 'current',
  }));
}

/** Dated milestones from status changes, collapsing consecutive changes within the same stage. */
export function timelineFor(events: Array<{ toStatus: string | null; fromStatus: string | null; createdAt: Date }>) {
  const out: Array<{ at: string; stage: CustomerStage; label: string }> = [];
  for (const e of events) {
    if (!e.toStatus || e.toStatus === e.fromStatus || !(e.toStatus in STATUS_STAGE)) continue;
    const stage = stageOf(e.toStatus as ApplicationStatus);
    if (out.at(-1)?.stage === stage) continue;
    out.push({ at: e.createdAt.toISOString(), stage, label: TIMELINE_LABEL[stage] });
  }
  return out;
}
