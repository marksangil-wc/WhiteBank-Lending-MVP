import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '@whitebank/contracts';
import { PUBLIC_KEY, ROLES_KEY } from './roles.decorator';

export interface AuthUser { id: string; role: Role; name: string }

/** Global guard: every route needs a valid token and, if declared, an allowed role. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;
    const req = ctx.switchToHttp().getRequest();
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!token) throw new UnauthorizedException('Sign in required');
    try { req.user = this.jwt.verify<AuthUser>(token); } catch { throw new UnauthorizedException('Session expired'); }
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    if (roles?.length && !roles.includes(req.user.role)) {
      throw new ForbiddenException(`Role ${req.user.role} cannot perform this action`);
    }
    return true;
  }
}
