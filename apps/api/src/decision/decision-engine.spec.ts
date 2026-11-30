import { decide, DecisionInputs, ageOn, gradeFor, RULESET_V1 } from './decision-engine';

const PHP = (n: number) => String(n * 100);
const base = (over: Partial<DecisionInputs> = {}): DecisionInputs => ({
  asOfDate: '2026-11-30',
  dateOfBirth: '1990-04-12',
  monthlyIncomeCentavos: PHP(85_000),
  employmentMonths: 60,
  amountCentavos: PHP(150_000),
  tenorMonths: 24,
  annualRateBps: 2400,
  autoApproveLimitCentavos: PHP(200_000),
  bureau: { bureauScore: 702, tradelines: 8, existingDefault: false, monthlyDebtCentavos: PHP(8_000) },
  aml: { sanctionsHit: false, watchlist: [] },
  ...over,
});

describe('decide — outcomes', () => {
  it('F1 Maria: auto-approves at score 742 (grade A), as in the PRD, with no reason codes', () => {
    const r = decide(base());
    expect(r.outcome).toBe('AUTO_APPROVE');
    expect(r.score).toBe(742);
    expect(r.grade).toBe('A');
    expect(r.reasonCodes).toEqual([]);
    expect(r.rulesetVersion).toBe(RULESET_V1.version);
  });

  it('F2 Joel: refers a thin file with readable reasons', () => {
    const r = decide(base({
      dateOfBirth: '1997-09-03', monthlyIncomeCentavos: PHP(45_000), employmentMonths: 14,
      amountCentavos: PHP(200_000), tenorMonths: 36,
      bureau: { bureauScore: 642, tradelines: 1, existingDefault: false, monthlyDebtCentavos: PHP(3_000) },
    }));
    expect(r.outcome).toBe('REFER');
    expect(r.score).toBe(612); // PRD F2: 612 (C)
    expect(r.grade).toBe('C');
    expect(r.reasonCodes.map((c) => c.code)).toEqual(['THIN_FILE', 'SCORE_IN_REFER_BAND']);
    r.reasonCodes.forEach((c) => expect(c.text.length).toBeGreaterThan(10));
  });

  it('F6 Ramon: sanctions hit declines before any score', () => {
    const r = decide(base({ aml: { sanctionsHit: true, watchlist: ['SIM-OFAC-SDN'] } }));
    expect(r.outcome).toBe('AUTO_DECLINE');
    expect(r.score).toBeNull();
    expect(r.reasonCodes.map((c) => c.code)).toEqual(['SANCTIONS_MATCH']);
  });

  it('declines when DTI including the new instalment exceeds 40%, even with a high bureau score', () => {
    const r = decide(base({ bureau: { bureauScore: 820, tradelines: 9, existingDefault: false, monthlyDebtCentavos: PHP(31_000) } }));
    expect(r.outcome).toBe('AUTO_DECLINE');
    expect(r.reasonCodes.map((c) => c.code)).toContain('DTI_ABOVE_CAP');
  });

  it.each([['2006-01-01', 20], ['1960-01-01', 66]])('declines age outside 21–65 (dob %s → %s)', (dob) => {
    expect(decide(base({ dateOfBirth: dob })).reasonCodes.map((c) => c.code)).toContain('AGE_OUT_OF_RANGE');
  });

  it('declines an existing default', () => {
    const r = decide(base({ bureau: { bureauScore: 702, tradelines: 8, existingDefault: true, monthlyDebtCentavos: PHP(8_000) } }));
    expect(r.outcome).toBe('AUTO_DECLINE');
    expect(r.reasonCodes.map((c) => c.code)).toEqual(['EXISTING_DEFAULT']);
  });

  it('declines a score below the refer band', () => {
    const r = decide(base({ employmentMonths: 6, bureau: { bureauScore: 590, tradelines: 5, existingDefault: false, monthlyDebtCentavos: PHP(8_000) } }));
    expect(r.outcome).toBe('AUTO_DECLINE');
    expect(r.reasonCodes.map((c) => c.code)).toEqual(['SCORE_BELOW_CUTOFF']);
  });

  it('refers a strong applicant whose amount is above the auto-approve limit', () => {
    const r = decide(base({ monthlyIncomeCentavos: PHP(200_000), amountCentavos: PHP(250_000) }));
    expect(r.outcome).toBe('REFER');
    expect(r.reasonCodes.map((c) => c.code)).toEqual(['ABOVE_AUTO_LIMIT']);
  });
});

describe('decide — failure handling', () => {
  it('bureau outage routes to manual review, never a decline', () => {
    const r = decide(base({ bureau: { unavailable: 'outage' } }));
    expect(r.outcome).toBe('REFER');
    expect(r.score).toBeNull();
    expect(r.reasonCodes.map((c) => c.code)).toEqual(['BUREAU_UNAVAILABLE']);
  });

  it('AML outage routes to manual review', () => {
    expect(decide(base({ aml: { unavailable: 'timeout' } })).reasonCodes.map((c) => c.code)).toContain('AML_UNAVAILABLE');
  });

  it('a policy knockout still declines during a bureau outage', () => {
    const r = decide(base({ dateOfBirth: '2010-01-01', bureau: { unavailable: 'outage' } }));
    expect(r.outcome).toBe('AUTO_DECLINE');
  });
});

describe('decide — reproducibility', () => {
  it('returns an identical result for identical stored inputs', () => {
    const inputs = base();
    const stored = JSON.parse(JSON.stringify(inputs));
    expect(decide(stored)).toEqual(decide(inputs));
  });
});

describe('helpers', () => {
  it('computes age on the as-of date, respecting birthdays', () => {
    expect(ageOn('1990-12-01', '2026-11-30')).toBe(35);
    expect(ageOn('1990-11-30', '2026-11-30')).toBe(36);
  });
  it('maps scores to grades', () => {
    expect([780, 700, 612, 560, 500].map(gradeFor)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });
});

describe('decide — income mismatch (PRD F3)', () => {
  it('refers when payslip income differs from declared by more than 10%, using verified income for DTI', () => {
    const r = decide(base({ monthlyIncomeCentavos: PHP(70_000), verifiedIncomeCentavos: PHP(58_000) }));
    expect(r.outcome).toBe('REFER');
    expect(r.reasonCodes.map((c) => c.code)).toContain('INCOME_MISMATCH');
    expect(r.ruleResults.find((x) => x.code === 'DTI')!.detail).toMatch(/DTI 2[0-9]\.\d\d%/);
  });
  it('passes when the payslip is within 10% of declared income', () => {
    const r = decide(base({ verifiedIncomeCentavos: PHP(80_000) }));
    expect(r.reasonCodes.map((c) => c.code)).not.toContain('INCOME_MISMATCH');
  });
});

describe('decide — income mismatch is judged on the payslip, not the typed figure (regression)', () => {
  it('still refers when staff confirm a figure equal to declared income but the payslip says otherwise', () => {
    const r = decide(base({ monthlyIncomeCentavos: PHP(70_000), payslipIncomeCentavos: PHP(40_000), verifiedIncomeCentavos: PHP(40_000) }));
    expect(r.reasonCodes.map((c) => c.code)).toContain('INCOME_MISMATCH');
  });
  it('uses the confirmed figure for DTI', () => {
    const r = decide(base({ monthlyIncomeCentavos: PHP(85_000), payslipIncomeCentavos: PHP(84_000), verifiedIncomeCentavos: PHP(60_000) }));
    expect(r.ruleResults.find((x) => x.code === 'DTI')!.detail).toMatch(/DTI 26\.\d\d%/);
  });
});

describe('decide — kill switch (PRD F8)', () => {
  it('sends an auto-approval to manual review', () => {
    const r = decide(base({ automationPaused: true }));
    expect(r.outcome).toBe('REFER');
    expect(r.reasonCodes.map((c) => c.code)).toEqual(['AUTOMATION_PAUSED']);
  });
  it('sends a soft auto-decline to manual review too', () => {
    const r = decide(base({ automationPaused: true, bureau: { bureauScore: 820, tradelines: 9, existingDefault: false, monthlyDebtCentavos: PHP(31_000) } }));
    expect(r.outcome).toBe('REFER');
    expect(r.reasonCodes.map((c) => c.code)).toEqual(['DTI_ABOVE_CAP', 'AUTOMATION_PAUSED']);
  });
  it('regression: a case referred anyway shows the paused switch in the rule table, reason codes unchanged', () => {
    const joel = base({ automationPaused: true, bureau: { bureauScore: 642, tradelines: 1, existingDefault: false, monthlyDebtCentavos: PHP(3_000) } });
    const r = decide(joel);
    expect(r.outcome).toBe('REFER');
    expect(r.ruleResults.at(-1)).toMatchObject({ code: 'KILL_SWITCH', outcome: 'REFER' });
    expect(r.reasonCodes.map((c) => c.code)).not.toContain('AUTOMATION_PAUSED');
  });
  it('never softens a sanctions decline', () => {
    expect(decide(base({ automationPaused: true, aml: { sanctionsHit: true, watchlist: ['X'] } })).outcome).toBe('AUTO_DECLINE');
  });
});

describe('decide — versioned thresholds (PRD F8)', () => {
  it('uses the thresholds it is given and reports their version', () => {
    const wider = { ...RULESET_V1, version: 'ruleset-v2', approveFrom: 600 };
    const joel = base({ amountCentavos: PHP(100_000), bureau: { bureauScore: 650, tradelines: 5, existingDefault: false, monthlyDebtCentavos: PHP(8_000) } }); // 650 + 40 = 690
    expect(decide(joel).outcome).toBe('REFER');
    const r = decide(joel, wider);
    expect(r).toMatchObject({ outcome: 'AUTO_APPROVE', rulesetVersion: 'ruleset-v2' });
  });
  it('reproduces from the ruleset stored in the inputs', () => {
    const inputs = base({ ruleset: { ...RULESET_V1, version: 'ruleset-v9', dtiCapBps: 1500 } });
    expect(decide(inputs).reasonCodes.map((c) => c.code)).toContain('DTI_ABOVE_CAP');
    expect(decide(inputs).rulesetVersion).toBe('ruleset-v9');
  });
});
