import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CustomerAccount } from '../entities/modules/customer';

/** Token claim that marks a customer-app session. Staff tokens carry `id` instead, so neither works on the other's routes. */
export const CUSTOMER_TOKEN_TYPE = 'customer';

export interface CustomerPrincipal { accountId: string; applicantId: string; name: string }

/**
 * Guards the customer-app routes (they are @Public() to the staff guard). Accepts only customer tokens and
 * re-reads the account on every request, so a removed account stops working at once.
 */
@Injectable()
export class CustomerGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, @InjectRepository(CustomerAccount) private readonly accounts: Repository<CustomerAccount>) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!token) throw new UnauthorizedException('Sign in required');
    let claims: { cid?: unknown; typ?: unknown };
    try { claims = this.jwt.verify<{ cid?: unknown; typ?: unknown }>(token); } catch { throw new UnauthorizedException('Session expired'); }
    if (claims.typ !== CUSTOMER_TOKEN_TYPE || typeof claims.cid !== 'string') throw new UnauthorizedException('Invalid session');
    const account = await this.accounts.findOne({ where: { id: claims.cid } });
    if (!account) throw new UnauthorizedException('This account no longer exists');
    req.customer = { accountId: account.id, applicantId: account.applicantId, name: account.applicant.fullName } satisfies CustomerPrincipal;
    return true;
  }
}
