import { BadRequestException } from '@nestjs/common';
import { RULESET_V1 } from '../decision/decision-engine';
import { validateParams } from './rulesets.service';

const { version: _v, ...v1 } = RULESET_V1; // eslint-free: version is set by the server
void _v;

describe('validateParams', () => {
  it('accepts the current policy', () => expect(() => validateParams(v1)).not.toThrow());
  it.each([
    [{ ...v1, ageMin: 66, ageMax: 65 }, /ageMin must be below ageMax/],
    [{ ...v1, referFrom: 720, approveFrom: 700 }, /referFrom must be below approveFrom/],
    [{ ...v1, dtiCapBps: 9000 }, /dtiCapBps/],
    [{ ...v1, approveFrom: 700.5 }, /approveFrom/],
  ])('rejects %o', (p, msg) => {
    try { validateParams(p); throw new Error('expected a failure'); } catch (e) {
      expect(e).toBeInstanceOf(BadRequestException);
      expect(JSON.stringify((e as BadRequestException).getResponse())).toMatch(msg);
    }
  });
});
