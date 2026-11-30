import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../auth/auth.guard';
import { Public } from '../auth/roles.decorator';
import { customerAuthLimit } from '../config';
import { CustomerGuard, CustomerPrincipal } from './customer.guard';
import { CustomerService } from './customer.service';
import { CustomerApplicationDto, RegisterDto, SignInDto } from './dto';

type Req = { customer: CustomerPrincipal; protocol: string; get(name: string): string | undefined };

/** Base URL the eKYC provider sends the browser back to: PUBLIC_API_URL, else this request's own host. */
function publicBase(r: Req) {
  return (process.env.PUBLIC_API_URL?.trim() || `${r.protocol}://${r.get('host')}`).replace(/\/$/, '');
}

/** Fixed page shown when the borrower comes back from identity verification. Nothing from the request is echoed. */
const COMPLETE_PAGE = (ok: boolean) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WhiteBank</title>
<style>body{margin:0;font-family:-apple-system,system-ui,sans-serif;background:#E6E4F2;color:#131214;display:grid;place-items:center;min-height:100vh}main{background:#fff;border-radius:16px;padding:28px 24px;margin:16px;max-width:360px;text-align:center}h1{font-size:20px;margin:0 0 8px}p{color:#424242;margin:0}</style></head>
<body><main><h1>${ok ? 'Verification finished' : 'Verification link not recognised'}</h1><p>${ok ? 'You can close this page and return to the WhiteBank app.' : 'Please start the identity check again from the WhiteBank app.'}</p></main></body></html>`;

/** Sign-up and sign-in for the customer app. Public, with a tight rate limit (CUSTOMER_AUTH_LIMIT per minute). */
@Public() @Controller('customer')
export class CustomerAuthController {
  constructor(private readonly svc: CustomerService) {}

  @Throttle({ default: { ttl: 60_000, limit: () => customerAuthLimit() } }) @Post('register')
  register(@Body() dto: RegisterDto) { return this.svc.register(dto); }

  @Throttle({ default: { ttl: 60_000, limit: () => customerAuthLimit() } }) @Post('sign-in')
  signIn(@Body() dto: SignInDto) { return this.svc.signIn(dto); }

  /** eKYC redirect target (the provider appends ?token=<BizToken>). Records the outcome; shows a fixed page. */
  @Throttle({ default: { ttl: 60_000, limit: () => customerAuthLimit() } }) @Get('ekyc/complete') @Header('Content-Type', 'text/html; charset=utf-8')
  async ekycComplete(@Query('token') token?: string) {
    const ok = typeof token === 'string' && token.length > 0 && token.length <= 200 && !!(await this.svc.completeIdentityCheck(token));
    return COMPLETE_PAGE(ok);
  }
}

/**
 * The borrower's own data. @Public() only skips the staff guard; CustomerGuard requires a customer token,
 * and every query is scoped to that customer's applicant.
 */
@Public() @UseGuards(CustomerGuard) @Controller('customer')
export class CustomerController {
  constructor(private readonly svc: CustomerService) {}

  @Get('me') me(@Req() r: Req) { return this.svc.me(r.customer); }
  @Get('products') products() { return this.svc.products(); }
  @Get('applications') list(@Req() r: Req) { return this.svc.list(r.customer); }
  @Post('applications') apply(@Req() r: Req, @Body() dto: CustomerApplicationDto) { return this.svc.apply(r.customer, dto); }
  @Get('applications/:id') detail(@Req() r: Req, @Param('id', ParseUUIDPipe) id: string) { return this.svc.detail(r.customer, id); }
  @Get('wallet') wallet(@Req() r: Req) { return this.svc.wallet(r.customer); }
  @Post('ekyc') startEkyc(@Req() r: Req) { return this.svc.startIdentityCheck(r.customer, `${publicBase(r)}/customer/ekyc/complete`); }
  @Get('ekyc/latest') latestEkyc(@Req() r: Req) { return this.svc.latestIdentityCheck(r.customer); }
  @Get('ekyc/:id') ekyc(@Req() r: Req, @Param('id', ParseUUIDPipe) id: string) { return this.svc.identityCheck(r.customer, id); }
}

/** Staff: identity checks of the borrower behind a case (only for cases the role can see). */
@Controller('applications/:id')
export class CaseIdentityController {
  constructor(private readonly svc: CustomerService) {}
  @Get('identity-checks') list(@Param('id', ParseUUIDPipe) id: string, @Req() r: { user: AuthUser }) { return this.svc.identityChecksForCase(id, r.user); }
}
