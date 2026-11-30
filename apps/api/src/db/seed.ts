/** Synthetic demo data only. Names follow the PRD's example flows. */
import { DataSource } from 'typeorm';
import { AppDataSource } from './data-source';
import { Applicant, LoanProduct, User } from '../entities';

const PHP = (pesos: number) => String(pesos * 100); // pesos → centavos

export async function seed(ds: DataSource) {
  await ds.transaction(async (m) => {
    await m.upsert(User, [
      { email: 'officer@whitebank.test', name: 'Lea Officer', role: 'LOAN_OFFICER', authorityLimitCentavos: null },
      { email: 'officer2@whitebank.test', name: 'Ben Officer', role: 'LOAN_OFFICER', authorityLimitCentavos: null },
      { email: 'approver@whitebank.test', name: 'Ana Approver', role: 'APPROVER', authorityLimitCentavos: PHP(150_000) },
      { email: 'senior.approver@whitebank.test', name: 'Sam Senior Approver', role: 'APPROVER', authorityLimitCentavos: PHP(500_000) },
      { email: 'ops@whitebank.test', name: 'Oscar Ops', role: 'LOAN_OPERATIONS', authorityLimitCentavos: null },
      { email: 'ops2@whitebank.test', name: 'Olive Ops Checker', role: 'LOAN_OPERATIONS', authorityLimitCentavos: null },
      { email: 'compliance@whitebank.test', name: 'Diane Yu', role: 'COMPLIANCE', authorityLimitCentavos: null },
    ], ['email']);

    await m.upsert(LoanProduct, [{
      code: 'PL-STD', name: 'Personal Loan',
      minAmountCentavos: PHP(20_000), maxAmountCentavos: PHP(500_000),
      minTenorMonths: 6, maxTenorMonths: 36, annualRateBps: 2400,
      autoApproveLimitCentavos: PHP(200_000), rulesetVersion: 'ruleset-v1',
    }], ['code']);

    const applicants: Partial<Applicant>[] = [
      { fullName: 'Maria Santos', dateOfBirth: '1990-04-12', monthlyIncomeCentavos: PHP(85_000), employer: 'Acme Logistics', employmentMonths: 60, simProfile: 'prime' },
      { fullName: 'Joel Reyes', dateOfBirth: '1997-09-03', monthlyIncomeCentavos: PHP(45_000), employer: 'Freelance', employmentMonths: 14, simProfile: 'thin-file' },
      { fullName: 'Ramon Cruz', dateOfBirth: '1985-01-20', monthlyIncomeCentavos: PHP(60_000), employer: 'Delta Trading', employmentMonths: 36, simProfile: 'sanctions-hit' },
      { fullName: 'Liza Navarro', dateOfBirth: '1988-07-30', monthlyIncomeCentavos: PHP(70_000), employer: 'Bayview Clinic', employmentMonths: 48, simProfile: 'high-dti' },
    ];
    // Every amount a product allows must be approvable by someone, or escalated cases could only be declined.
    const approvers = await m.find(User, { where: { role: 'APPROVER' } });
    const top = approvers.reduce((max, u) => (u.authorityLimitCentavos && BigInt(u.authorityLimitCentavos) > max ? BigInt(u.authorityLimitCentavos) : max), 0n);
    for (const p of await m.find(LoanProduct)) {
      if (BigInt(p.maxAmountCentavos) > top) throw new Error(`No approver can approve the ${p.code} maximum; raise an authority limit`);
    }

    for (const a of applicants) {
      const existing = await m.findOne(Applicant, { where: { fullName: a.fullName! } });
      if (!existing) await m.save(Applicant, a);
    }
  });
}

if (require.main === module) {
  AppDataSource.initialize()
    .then(() => seed(AppDataSource))
    .then(() => AppDataSource.destroy())
    .then(() => console.log('Seed complete'))
    .catch((e) => { console.error(e); process.exit(1); });
}
