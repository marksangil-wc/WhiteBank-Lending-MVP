import { combinedConditions, committeeMinutes, committeeOutcome, VoteLine } from './committee-rules';

const at = new Date('2026-11-30T03:00:00Z');
const v = (memberName: string, vote: 'APPROVE' | 'DECLINE', conditions: string | null = null): VoteLine => ({ memberName, vote, conditions, at });

describe('committee rules', () => {
  it('waits for quorum', () => {
    expect(committeeOutcome([v('A', 'APPROVE'), v('B', 'APPROVE')], 3)).toBeNull();
  });
  it('majority approve approves; majority decline declines; a tie declines', () => {
    expect(committeeOutcome([v('A', 'APPROVE'), v('B', 'DECLINE'), v('C', 'APPROVE')], 3)).toBe('APPROVED');
    expect(committeeOutcome([v('A', 'DECLINE'), v('B', 'DECLINE'), v('C', 'APPROVE')], 3)).toBe('DECLINED');
    expect(committeeOutcome([v('A', 'APPROVE'), v('B', 'DECLINE')], 2)).toBe('DECLINED');
  });
  it('regression: lists an identical condition once, with every member who set it', () => {
    expect(combinedConditions([v('Ana', 'APPROVE', 'Insure the unit'), v('Sam', 'APPROVE', 'Insure the unit'), v('Paolo', 'APPROVE', ' Insure the unit ')]))
      .toBe('- Insure the unit (Ana, Sam, Paolo)');
  });

  it('keeps only approving members’ conditions', () => {
    expect(combinedConditions([v('A', 'APPROVE', 'Lien before release'), v('B', 'DECLINE', 'ignored'), v('C', 'APPROVE')])).toBe('- Lien before release (A)');
    expect(combinedConditions([v('A', 'APPROVE')])).toBeNull();
  });
  it('minutes list each vote, the outcome and the conditions', () => {
    const text = committeeMinutes({
      reference: 'WB-1', applicantName: 'Carlo Mendoza', amountCentavos: '450000000', tenorMonths: 240, quorum: 3,
      referredBy: 'Ana', recommendedBy: 'Lea', votes: [v('Ana', 'APPROVE', 'Fire insurance'), v('Sam', 'APPROVE'), v('Paolo', 'DECLINE')],
      outcome: 'APPROVED', decidedAt: at,
    });
    expect(text).toContain('₱4,500,000.00 over 240 months');
    expect(text).toContain('- Ana: APPROVE — Fire insurance');
    expect(text).toContain('- Paolo: DECLINE');
    expect(text).toContain('Outcome: APPROVED (2 approve, 1 decline)');
    expect(text).toContain('- Fire insurance (Ana)');
  });
});
