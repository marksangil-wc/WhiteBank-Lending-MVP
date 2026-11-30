import { hashPassword, verifyPassword } from '../auth/password';
import { stageOf, stepsFor, timelineFor } from './progress';
import { mask } from './customer.service';

describe('customer progress', () => {
  it('maps every internal status to a plain stage', () => {
    expect(stageOf('DRAFT')).toBe('RECEIVED');
    expect(stageOf('SUBMITTED')).toBe('CHECKING');
    expect(stageOf('ESCALATED')).toBe('UNDER_REVIEW');
    expect(stageOf('INFO_REQUESTED')).toBe('DOCUMENTS_NEEDED');
    expect(stageOf('AUTO_APPROVED')).toBe('APPROVED');
    expect(stageOf('AUTO_DECLINED')).toBe('NOT_APPROVED');
    expect(stageOf('BOOKED')).toBe('PREPARING_LOAN');
    expect(stageOf('DISBURSED')).toBe('DISBURSED');
  });

  it('marks steps done, current and still to do', () => {
    const s = stepsFor('APPROVED').map((x) => x.state);
    expect(s).toEqual(['done', 'done', 'done', 'current', 'todo', 'todo', 'todo']);
    expect(stepsFor('DISBURSED').every((x) => x.state === 'done')).toBe(true);
  });

  it('stops a declined case on the step it reached', () => {
    expect(stepsFor('DECLINED').map((x) => x.state)).toEqual(['done', 'done', 'stopped', 'todo', 'todo', 'todo', 'todo']);
    expect(stepsFor('AUTO_DECLINED')[1].state).toBe('stopped');
  });

  it('stops a withdrawn case where it was withdrawn from', () => {
    expect(stepsFor('WITHDRAWN', 'REFERRED')[2].state).toBe('stopped');
    expect(stepsFor('WITHDRAWN', null)[0].state).toBe('stopped');
  });

  it('builds a timeline from status changes only, merging steps inside one stage', () => {
    const t = (to: string | null, from: string | null, min: number) => ({ toStatus: to, fromStatus: from, createdAt: new Date(Date.UTC(2026, 10, 30, 8, min)) });
    const out = timelineFor([
      t('DRAFT', null, 0), t('DRAFT', 'DRAFT', 1), t('SUBMITTED', 'DRAFT', 2), t('REFERRED', 'SUBMITTED', 3),
      t('RECOMMENDED', 'REFERRED', 4), t('APPROVED', 'RECOMMENDED', 5), t(null, null, 6),
    ]);
    expect(out.map((e) => e.stage)).toEqual(['RECEIVED', 'CHECKING', 'UNDER_REVIEW', 'APPROVED']);
    expect(out[2]).toEqual({ at: '2026-11-30T08:03:00.000Z', stage: 'UNDER_REVIEW', label: 'Being reviewed by our loan team' });
  });

  it('masks a payout account to its last four characters', () => {
    expect(mask('SIM-ACCT-12345678')).toBe('•••• 5678');
    expect(mask('1234')).toBe('1234');
  });
});

describe('customer passwords', () => {
  it('verifies the right password and rejects others', async () => {
    const h = await hashPassword('correct horse');
    expect(h).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    await expect(verifyPassword('correct horse', h)).resolves.toBe(true);
    await expect(verifyPassword('wrong horse', h)).resolves.toBe(false);
  });

  it('salts every hash and rejects malformed stored values', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
    await expect(verifyPassword('x', 'plain-text')).resolves.toBe(false);
    await expect(verifyPassword('x', 'scrypt$00$')).resolves.toBe(false);
  });
});
