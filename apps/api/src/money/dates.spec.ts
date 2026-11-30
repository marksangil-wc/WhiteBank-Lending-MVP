import { addMonths, firstDueDateFor } from './dates';

describe('dates', () => {
  it('adds months across a year end', () => expect(addMonths('2026-11-15', 2)).toBe('2027-01-15'));
  it('caps the due day at 28 so February always has it', () => expect(addMonths('2026-01-31', 1)).toBe('2026-02-28'));
  it('first due date is one month after booking', () => expect(firstDueDateFor(new Date('2026-11-30T03:00:00Z'))).toBe('2026-12-28'));
});
