import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Role } from '@whitebank/contracts';
import { User } from '../entities';
import { PUBLIC_KEY, ROLES_KEY } from './roles.decorator';

export interface AuthUser { id: string; role: Role; name: string }

/**
 * Global guard: every route needs a valid token and, if declared, an allowed role.
 * The token only identifies the user; the role is re-read from the database on every request,
 * so a role change or removal takes effect immediately.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly reflector: Reflector, @InjectRepository(User) private readonly users: Repository<User>) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;
    const req = ctx.switchToHttp().getRequest();
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!token) throw new UnauthorizedException('Sign in required');
    let claims: { id?: unknown };
    try { claims = this.jwt.verify<{ id?: unknown }>(token); } catch { throw new UnauthorizedException('Session expired'); }
    if (typeof claims.id !== 'string') throw new UnauthorizedException('Invalid session');
    const user = await this.users.findOne({ where: { id: claims.id } });
    if (!user) throw new UnauthorizedException('This user no longer exists');
    req.user = { id: user.id, role: user.role, name: user.name } satisfies AuthUser;
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    if (roles?.length && !roles.includes(user.role)) {
      throw new ForbiddenException(`Role ${user.role} cannot perform this action`);
    }
    return true;
  }
}
