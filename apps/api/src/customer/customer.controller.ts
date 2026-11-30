import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/roles.decorator';
import { customerAuthLimit } from '../config';
import { CustomerGuard, CustomerPrincipal } from './customer.guard';
import { CustomerService } from './customer.service';
import { CustomerApplicationDto, RegisterDto, SignInDto } from './dto';

type Req = { customer: CustomerPrincipal };

/** Sign-up and sign-in for the customer app. Public, with a tight rate limit (CUSTOMER_AUTH_LIMIT per minute). */
@Public() @Controller('customer')
export class CustomerAuthController {
  constructor(private readonly svc: CustomerService) {}

  @Throttle({ default: { ttl: 60_000, limit: () => customerAuthLimit() } }) @Post('register')
  register(@Body() dto: RegisterDto) { return this.svc.register(dto); }

  @Throttle({ default: { ttl: 60_000, limit: () => customerAuthLimit() } }) @Post('sign-in')
  signIn(@Body() dto: SignInDto) { return this.svc.signIn(dto); }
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
}
