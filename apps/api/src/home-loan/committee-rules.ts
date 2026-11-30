/** Members needed before the committee decides. */
export const COMMITTEE_QUORUM = 3;

export interface VoteLine { memberName: string; vote: 'APPROVE' | 'DECLINE'; conditions: string | null; at: Date }

/** Majority of the votes cast at quorum; a tie declines (the bank needs a clear yes to lend). */
export function committeeOutcome(votes: Array<Pick<VoteLine, 'vote'>>, quorum: number): 'APPROVED' | 'DECLINED' | null {
  if (votes.length < quorum) return null;
  const approves = votes.filter((v) => v.vote === 'APPROVE').length;
  return approves > votes.length - approves ? 'APPROVED' : 'DECLINED';
}

/** Conditions from the approving members, one per line, in voting order. */
export function combinedConditions(votes: VoteLine[]): string | null {
  // The same condition from several members is listed once, with everyone who set it.
  const byText = new Map<string, string[]>();
  for (const v of votes) {
    if (v.vote !== 'APPROVE' || !v.conditions) continue;
    const key = v.conditions.trim();
    byText.set(key, [...(byText.get(key) ?? []), v.memberName]);
  }
  const lines = [...byText].map(([text, names]) => `- ${text} (${names.join(', ')})`);
  return lines.length ? lines.join('\n') : null;
}

const peso = (c: string) => {
  const v = BigInt(c);
  return `₱${(v / 100n).toLocaleString('en-PH')}.${(v % 100n).toString().padStart(2, '0')}`;
};

/** Plain-text minutes kept on the case: what was decided, who voted how, and the conditions. */
export function committeeMinutes(p: {
  reference: string; applicantName: string; amountCentavos: string; tenorMonths: number; quorum: number;
  referredBy: string; recommendedBy: string; votes: VoteLine[]; outcome: 'APPROVED' | 'DECLINED'; decidedAt: Date;
}): string {
  const approves = p.votes.filter((v) => v.vote === 'APPROVE').length;
  const conditions = p.outcome === 'APPROVED' ? combinedConditions(p.votes) : null;
  return [
    `Credit committee minutes — ${p.reference}`,
    `Borrower: ${p.applicantName}. Amount: ${peso(p.amountCentavos)} over ${p.tenorMonths} months.`,
    `Recommended by ${p.recommendedBy}; referred to committee by ${p.referredBy}. Quorum: ${p.quorum}.`,
    'Votes:',
    ...p.votes.map((v) => `- ${v.memberName}: ${v.vote}${v.conditions ? ` — ${v.conditions}` : ''} (${v.at.toISOString()})`),
    `Outcome: ${p.outcome} (${approves} approve, ${p.votes.length - approves} decline) on ${p.decidedAt.toISOString()}.`,
    conditions ? `Conditions of approval:\n${conditions}` : 'Conditions of approval: none',
  ].join('\n');
}
