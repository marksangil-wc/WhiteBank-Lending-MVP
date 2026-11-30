import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard } from './auth.guard';
import { ROLES_KEY } from './roles.decorator';

const jwt = new JwtService({ secret: 't' });
function ctx(token: string | null, roles?: string[]) {
  const req: any = { headers: token ? { authorization: `Bearer ${token}` } : {} };
  const handler = () => undefined;
  if (roles) Reflect.defineMetadata(ROLES_KEY, roles, handler);
  return { req, c: { getHandler: () => handler, getClass: () => class {}, switchToHttp: () => ({ getRequest: () => req }) } as any };
}

describe('AuthGuard', () => {
  const guard = new AuthGuard(jwt, new Reflector());
  it('rejects a request with no token', () => {
    expect(() => guard.canActivate(ctx(null).c)).toThrow(UnauthorizedException);
  });
  it('blocks a loan officer from an approver-only route', () => {
    const t = jwt.sign({ id: 'u1', role: 'LOAN_OFFICER', name: 'x' });
    expect(() => guard.canActivate(ctx(t, ['APPROVER']).c)).toThrow(ForbiddenException);
  });
  it('lets an approver through an approver-only route', () => {
    const t = jwt.sign({ id: 'u2', role: 'APPROVER', name: 'y' });
    const { c, req } = ctx(t, ['APPROVER']);
    expect(guard.canActivate(c)).toBe(true);
    expect(req.user.role).toBe('APPROVER');
  });
});
