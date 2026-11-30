/** Synthetic demo data only. Names follow the PRD's example flows. */
import { DataSource } from 'typeorm';
import { AppDataSource } from './data-source';
import { IsNull } from 'typeorm';
import { Applicant, LoanProduct, Ruleset, SuperAdmin, User } from '../entities';
import { hashPassword } from '../auth/password';
import { RULESET_V1 } from '../decision/decision-engine';
import { seedCollections } from './seeds/collections';
import { seedHomeLoan } from './seeds/home-loan';
import { seedIntake } from './seeds/intake';

const PHP = (pesos: number) => String(pesos * 100); // pesos → centavos

/** Demo password for every seeded staff user and the superadmin (synthetic demo data only). */
export const DEMO_PASSWORD = 'pass123';
export const SUPERADMIN_USERNAME = 'superadmin';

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
      { email: 'branch@whitebank.test', name: 'Grace Lim', role: 'BRANCH_OFFICER', authorityLimitCentavos: null },
      { email: 'risk@whitebank.test', name: 'Celia Ortiz', role: 'CREDIT_RISK', authorityLimitCentavos: null },
      { email: 'risk2@whitebank.test', name: 'Rafael Gomez', role: 'CREDIT_RISK', authorityLimitCentavos: null },
      { email: 'risk3@whitebank.test', name: 'Hannah Lopez', role: 'CREDIT_RISK', authorityLimitCentavos: null },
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
      { fullName: 'Liza Navarro', dateOfBirth: '1988-07-30', monthlyIncomeCentavos: PHP(70_000), employer: 'Bayview Clinic', employmentMonths: 48, simProfile: 'income-mismatch' },
      { fullName: 'Bea Ramirez', dateOfBirth: '1991-03-14', monthlyIncomeCentavos: PHP(70_000), employer: 'Northpoint BPO', employmentMonths: 40, simProfile: 'high-dti' },
    ];
    // Every amount a product allows must be approvable by someone, or escalated cases could only be declined.
    // Secured products are the exception: amounts above every approver go to the credit committee (PRD F5).
    const approvers = await m.find(User, { where: { role: 'APPROVER' } });
    const top = approvers.reduce((max, u) => (u.authorityLimitCentavos && BigInt(u.authorityLimitCentavos) > max ? BigInt(u.authorityLimitCentavos) : max), 0n);
    for (const p of await m.find(LoanProduct, { where: { secured: false } })) {
      if (BigInt(p.maxAmountCentavos) > top) throw new Error(`No approver can approve the ${p.code} maximum; raise an authority limit`);
    }

    if (!(await m.count(Ruleset))) {
      await m.save(Ruleset, m.create(Ruleset, { version: RULESET_V1.version, params: RULESET_V1, status: 'LIVE', notes: 'Initial policy', createdBy: null, approvedBy: null, approvedAt: new Date(), testReport: null }));
    }

    for (const a of applicants) {
      const existing = await m.findOne(Applicant, { where: { fullName: a.fullName! } });
      if (!existing) await m.save(Applicant, a);
      else if (existing.simProfile !== a.simProfile) await m.update(Applicant, { id: existing.id }, { simProfile: a.simProfile });
    }

    // Each track seeds its own data (db/seeds/*), so tracks never edit this file.
    await seedIntake(m);
    await seedHomeLoan(m);
    await seedCollections(m);

    // Demo passwords: every seeded staff user without one gets DEMO_PASSWORD (users who signed up keep theirs).
    const noPassword = await m.find(User, { where: { passwordHash: IsNull() }, select: { id: true } });
    for (const u of noPassword) await m.update(User, { id: u.id }, { passwordHash: await hashPassword(DEMO_PASSWORD) });
    if (!(await m.findOne(SuperAdmin, { where: { username: SUPERADMIN_USERNAME } }))) {
      await m.insert(SuperAdmin, { username: SUPERADMIN_USERNAME, passwordHash: await hashPassword(DEMO_PASSWORD) });
    }
  });
}

if (require.main === module) {
  AppDataSource.initialize()
    .then(() => seed(AppDataSource))
    .then(() => AppDataSource.destroy())
    .then(() => console.log('Seed complete'))
    // exitCode (not process.exit) lets the error finish writing to the log before Node exits.
    .catch((e) => { console.error('Seed failed:', e); process.exitCode = 1; return AppDataSource.destroy().catch(() => undefined); });
}
