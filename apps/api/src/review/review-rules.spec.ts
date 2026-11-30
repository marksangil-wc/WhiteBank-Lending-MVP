import { BadRequestException, ForbiddenException, UnprocessableEntityException } from '@nestjs/common';
import type { DecisionRecord, Recommendation } from '../entities';
import { assertMakerChecker, assertNoHardDecline, assertWithinAuthority, checkApproverOverride, checkRecommendationOverride } from './review-rules';

const dec = (outcome: DecisionRecord['outcome'], codes: string[] = []) => ({ outcome, reasonCodes: codes.map((code) => ({ code, text: code })) }) as DecisionRecord;

describe('review rules', () => {
  describe('checkRecommendationOverride', () => {
    it('allows any recommendation on a referred case without a reason', () => {
      expect(checkRecommendationOverride(dec('REFER', ['THIN_FILE']), 'APPROVE')).toEqual({ isOverride: false });
    });
    it('requires a reason to approve an auto-declined case', () => {
      expect(() => checkRecommendationOverride(dec('AUTO_DECLINE', ['DTI_ABOVE_CAP']), 'APPROVE')).toThrow(BadRequestException);
      expect(checkRecommendationOverride(dec('AUTO_DECLINE', ['DTI_ABOVE_CAP']), 'COUNTER_OFFER', 'REDUCED_EXPOSURE')).toEqual({ isOverride: true });
    });
    it('needs a note when the reason is OTHER', () => {
      expect(() => checkRecommendationOverride(dec('AUTO_DECLINE', ['DTI_ABOVE_CAP']), 'APPROVE', 'OTHER', '  ')).toThrow(BadRequestException);
    });
    it.each(['SANCTIONS_MATCH', 'AGE_OUT_OF_RANGE'])('never lets a human override %s', (code) => {
      expect(() => checkRecommendationOverride(dec('AUTO_DECLINE', [code]), 'APPROVE', 'OTHER', 'x')).toThrow(UnprocessableEntityException);
    });
    it('agreeing with a decline is not an override', () => {
      expect(checkRecommendationOverride(dec('AUTO_DECLINE', ['SANCTIONS_MATCH']), 'DECLINE')).toEqual({ isOverride: false });
    });
  });

  describe('assertNoHardDecline', () => {
    it.each(['SANCTIONS_MATCH', 'AGE_OUT_OF_RANGE'])('refuses any approval of a %s decline', (code) => {
      expect(() => assertNoHardDecline(dec('AUTO_DECLINE', ['DTI_ABOVE_CAP', code]))).toThrow(UnprocessableEntityException);
    });
    it('allows soft declines and non-declines', () => {
      expect(() => assertNoHardDecline(dec('AUTO_DECLINE', ['DTI_ABOVE_CAP']))).not.toThrow();
      expect(() => assertNoHardDecline(dec('REFER', ['THIN_FILE']))).not.toThrow();
    });
  });

  describe('checkApproverOverride', () => {
    it('requires a reason to approve against a decline recommendation', () => {
      expect(() => checkApproverOverride({ action: 'DECLINE' } as Recommendation, 'APPROVE')).toThrow(BadRequestException);
      expect(checkApproverOverride({ action: 'DECLINE' } as Recommendation, 'APPROVE', 'BUREAU_DATA_ERROR')).toEqual({ isOverride: true });
      expect(checkApproverOverride({ action: 'APPROVE' } as Recommendation, 'APPROVE')).toEqual({ isOverride: false });
    });
  });

  describe('assertMakerChecker', () => {
    it('blocks the preparer from deciding their own recommendation', () => {
      expect(() => assertMakerChecker('u1', 'u1')).toThrow(ForbiddenException);
      expect(() => assertMakerChecker('u1', 'u2')).not.toThrow();
    });
  });

  describe('assertWithinAuthority', () => {
    const limit = String(150_000 * 100);
    it('allows an amount exactly at the limit', () => expect(() => assertWithinAuthority(15_000_000n, limit)).not.toThrow());
    it('blocks one centavo above the limit', () => expect(() => assertWithinAuthority(15_000_001n, limit)).toThrow(ForbiddenException));
    it('blocks a user with no limit', () => expect(() => assertWithinAuthority(1n, null)).toThrow(ForbiddenException));
  });
});
