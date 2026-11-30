import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Repository } from 'typeorm';
import type { User } from '../entities';
import { AuthGuard } from './auth.guard';
import { ROLES_KEY } from './roles.decorator';

const jwt = new JwtService({ secret: 'unit-test-secret-0123456789abcdef0123', signOptions: { algorithm: 'HS256' }, verifyOptions: { algorithms: ['HS256'] } });
const db: Record<string, Partial<User>> = {
  u1: { id: 'u1', role: 'LOAN_OFFICER', name: 'Lea' },
  u2: { id: 'u2', role: 'APPROVER', name: 'Ana' },
};
const users = { findOne: async ({ where }: { where: { id: string } }) => db[where.id] ?? null } as unknown as Repository<User>;

function ctx(token: string | null, roles?: string[]) {
  const req: { headers: Record<string, string>; user?: { role: string } } = { headers: token ? { authorization: `Bearer ${token}` } : {} };
  const handler = () => undefined;
  if (roles) Reflect.defineMetadata(ROLES_KEY, roles, handler);
  return { req, c: { getHandler: () => handler, getClass: () => class {}, switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext };
}

describe('AuthGuard', () => {
  const guard = new AuthGuard(jwt, new Reflector(), users);

  it('rejects a request with no token', async () => {
    await expect(guard.canActivate(ctx(null).c)).rejects.toThrow(UnauthorizedException);
  });
  it('rejects a token signed with another secret', async () => {
    const forged = new JwtService({ secret: 'change-me-dev-only' }).sign({ id: 'u2' });
    await expect(guard.canActivate(ctx(forged, ['APPROVER']).c)).rejects.toThrow(UnauthorizedException);
  });
  it('blocks a loan officer from an approver-only route', async () => {
    await expect(guard.canActivate(ctx(jwt.sign({ id: 'u1' }), ['APPROVER']).c)).rejects.toThrow(ForbiddenException);
  });
  it('lets an approver through and attaches the user from the database', async () => {
    const { c, req } = ctx(jwt.sign({ id: 'u2' }), ['APPROVER']);
    await expect(guard.canActivate(c)).resolves.toBe(true);
    expect(req.user).toEqual({ id: 'u2', role: 'APPROVER', name: 'Ana' });
  });
  it('ignores a role claim in the token and uses the database role', async () => {
    await expect(guard.canActivate(ctx(jwt.sign({ id: 'u1', role: 'APPROVER' }), ['APPROVER']).c)).rejects.toThrow(ForbiddenException);
  });
  it('rejects a token for a user that no longer exists', async () => {
    await expect(guard.canActivate(ctx(jwt.sign({ id: 'gone' })).c)).rejects.toThrow(UnauthorizedException);
  });
});
