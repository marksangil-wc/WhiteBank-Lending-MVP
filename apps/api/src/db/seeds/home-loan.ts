import type { EntityManager } from 'typeorm';
import { Applicant, LoanProduct, User } from '../../entities';

const PHP = (pesos: number) => String(pesos * 100); // pesos → centavos

/** Synthetic seed data for the F5 track (secured home loan through committee). Safe to re-run. */
export async function seedHomeLoan(m: EntityManager): Promise<void> {
  // Third approver so the credit committee can reach its quorum of three.
  await m.upsert(User, [
    { email: 'committee.approver@whitebank.test', name: 'Paolo Committee Approver', role: 'APPROVER', authorityLimitCentavos: PHP(500_000) },
  ], ['email']);

  // Every case is reviewed (auto-approve limit 0); amounts above every approver's limit go to committee.
  await m.upsert(LoanProduct, [{
    code: 'HL-STD', name: 'Home Loan',
    minAmountCentavos: PHP(500_000), maxAmountCentavos: PHP(10_000_000),
    minTenorMonths: 60, maxTenorMonths: 300, annualRateBps: 750,
    autoApproveLimitCentavos: '0', rulesetVersion: 'ruleset-v1', secured: true,
  }], ['code']);

  if (!(await m.findOne(Applicant, { where: { fullName: 'Carlo Mendoza' } }))) {
    await m.save(Applicant, m.create(Applicant, {
      fullName: 'Carlo Mendoza', dateOfBirth: '1986-05-22', monthlyIncomeCentavos: PHP(180_000),
      employer: 'Skyline Engineering Corp', employmentMonths: 96, simProfile: 'prime',
    }));
  }
}
