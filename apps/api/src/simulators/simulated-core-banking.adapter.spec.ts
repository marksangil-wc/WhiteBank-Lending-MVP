import { ConflictException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { CoreBookingRequest } from '@whitebank/contracts';
import type { SimCoreLoan } from '../entities';
import { SimulatedCoreBankingAdapter } from './simulated-core-banking.adapter';
import { SimulationControl } from './simulation-control.service';

const req: CoreBookingRequest = {
  idempotencyKey: 'bk-1', applicationId: 'app-1', customerRef: 'c', principalCentavos: '15000000', annualRateBps: 2400, tenorMonths: 24, firstDueDate: '2026-12-28',
};
const twin = { idempotencyKey: 'bk-1', applicationId: 'app-1', accountNumber: 'SIM-LN-TWIN', result: { accountNumber: 'SIM-LN-TWIN', schedule: [], source: 'SIMULATED_CORE' } } as unknown as SimCoreLoan;

/** Replays the interleaving where a concurrent twin commits between the by-key and by-application lookups. */
function repoWhereTwinCommitsBetweenLookups(other: SimCoreLoan): Repository<SimCoreLoan> {
  return {
    findOne: async ({ where }: { where: Partial<SimCoreLoan> }) => ('idempotencyKey' in where ? null : other),
    insert: async () => { throw new Error('should not insert'); },
    create: (x: SimCoreLoan) => x,
  } as unknown as Repository<SimCoreLoan>;
}

describe('SimulatedCoreBankingAdapter', () => {
  it('regression: a same-key twin that committed between lookups is a replay, not a conflict', async () => {
    const core = new SimulatedCoreBankingAdapter(repoWhereTwinCommitsBetweenLookups(twin), new SimulationControl());
    await expect(core.bookLoan(req)).resolves.toMatchObject({ accountNumber: 'SIM-LN-TWIN' });
  });
  it('still refuses a loan held for the same application under a different key', async () => {
    const core = new SimulatedCoreBankingAdapter(repoWhereTwinCommitsBetweenLookups({ ...twin, idempotencyKey: 'bk-other' } as SimCoreLoan), new SimulationControl());
    await expect(core.bookLoan(req)).rejects.toThrow(ConflictException);
  });
});
