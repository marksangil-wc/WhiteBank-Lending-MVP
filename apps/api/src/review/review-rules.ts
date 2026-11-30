import { BadRequestException, ForbiddenException, UnprocessableEntityException } from '@nestjs/common';
import type { DecisionRecord, Recommendation } from '../entities';
import { HARD_DECLINES } from '../decision/decision-engine';

/** Codes an officer or approver must pick when going against the automated outcome or the recommendation. */
export const OVERRIDE_REASONS: Record<string, string> = {
  VERIFIED_INCOME_HIGHER: 'Verified income is higher than declared',
  BUREAU_DATA_ERROR: 'Bureau data shown to be wrong',
  EXISTING_RELATIONSHIP: 'Long, clean banking relationship',
  REDUCED_EXPOSURE: 'Counter-offer reduces the exposure',
  OTHER: 'Other (note required)',
};

/** Hard policy rules. A human cannot override these (PRD §8: policy rules run first and are final). */
export const NON_OVERRIDABLE = HARD_DECLINES;

export type RecAction = 'APPROVE' | 'DECLINE' | 'COUNTER_OFFER';

/**
 * Override rule (assumption, documented in design notes):
 *  - AUTO_DECLINE → APPROVE/COUNTER_OFFER is an override: needs a reason code, and is blocked for hard policy rules.
 *  - REFER has no automated answer, so any recommendation is allowed without an override code.
 */
export function checkRecommendationOverride(decision: DecisionRecord, action: RecAction, reason?: string | null, note?: string | null) {
  if (decision.outcome !== 'AUTO_DECLINE' || action === 'DECLINE') return { isOverride: false };
  assertNoHardDecline(decision);
  requireReason(reason, note, 'Approving an automatically declined case');
  return { isOverride: true };
}

/**
 * A hard policy decline can never end in an approval, whoever approves it and whatever was recommended.
 * Checked at recommendation and again at the approver's decision.
 */
export function assertNoHardDecline(decision: DecisionRecord) {
  if (decision.outcome !== 'AUTO_DECLINE') return;
  const hard = decision.reasonCodes.filter((r) => NON_OVERRIDABLE.has(r.code));
  if (hard.length) throw new UnprocessableEntityException(`Cannot override a hard policy decline (${hard.map((r) => r.code).join(', ')})`);
}

/** An approver approving against a DECLINE recommendation is also an override. */
export function checkApproverOverride(rec: Recommendation, decision: 'APPROVE' | 'DECLINE', reason?: string | null, note?: string | null) {
  if (rec.action === 'DECLINE' && decision === 'APPROVE') {
    requireReason(reason, note, 'Approving against a decline recommendation');
    return { isOverride: true };
  }
  return { isOverride: false };
}

function requireReason(reason: string | null | undefined, note: string | null | undefined, what: string) {
  if (!reason) throw new BadRequestException(`${what} is an override and needs an override reason code`);
  if (!OVERRIDE_REASONS[reason]) throw new BadRequestException(`Unknown override reason ${reason}`);
  if (reason === 'OTHER' && !note?.trim()) throw new BadRequestException('Override reason OTHER needs a note');
}

/** Maker-checker: whoever prepared the recommendation cannot approve it. */
export function assertMakerChecker(preparedById: string, deciderId: string) {
  if (preparedById === deciderId) throw new ForbiddenException('Maker-checker: you prepared this recommendation, so another user must decide it');
}

/** Authority limit: the approver's limit must cover the amount being approved. */
export function assertWithinAuthority(amountCentavos: bigint, limitCentavos: string | null) {
  if (limitCentavos === null || amountCentavos > BigInt(limitCentavos)) {
    throw new ForbiddenException({
      statusCode: 403, error: 'AUTHORITY_EXCEEDED',
      message: `Amount ₱${(amountCentavos / 100n).toLocaleString('en-PH')} is above your approval authority of ₱${limitCentavos ? (BigInt(limitCentavos) / 100n).toLocaleString('en-PH') : '0'}. Escalate it to a higher approver.`,
    });
  }
}
