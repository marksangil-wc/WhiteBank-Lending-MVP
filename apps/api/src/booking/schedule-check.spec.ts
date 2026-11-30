import { BadGatewayException } from '@nestjs/common';
import type { CoreBookingResult } from '@whitebank/contracts';
import { assertScheduleReconciles } from './booking.service';

const line = (seq: number, p: string, i: string, t = String(BigInt(p) + BigInt(i))) => ({ seq, dueDate: '2027-01-28', principalCentavos: p, interestCentavos: i, totalCentavos: t });
const res = (lines: ReturnType<typeof line>[]): CoreBookingResult => ({ accountNumber: 'X', schedule: lines, source: 'SIMULATED_CORE' });

describe('assertScheduleReconciles', () => {
  it('accepts a schedule whose principal sums to the loan', () => {
    expect(() => assertScheduleReconciles(res([line(1, '600', '10'), line(2, '400', '5')]), 1000n, 2)).not.toThrow();
  });
  it('rejects a schedule that is one centavo short', () => {
    expect(() => assertScheduleReconciles(res([line(1, '600', '10'), line(2, '399', '5')]), 1000n, 2)).toThrow(BadGatewayException);
  });
  it('rejects a line whose total is not principal + interest', () => {
    expect(() => assertScheduleReconciles(res([line(1, '600', '10', '611'), line(2, '400', '5')]), 1000n, 2)).toThrow(BadGatewayException);
  });
  it('rejects the wrong number of lines', () => {
    expect(() => assertScheduleReconciles(res([line(1, '1000', '10')]), 1000n, 2)).toThrow(BadGatewayException);
  });
});
