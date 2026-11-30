import { Body, ConflictException, Controller, Get, Headers, NotFoundException, Post, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { IsEmail, IsIn, IsString, Length, MaxLength, MinLength } from 'class-validator';
import { Repository } from 'typeorm';
import type { Role } from '@whitebank/contracts';
import { isDemoMode, staffAuthLimit } from '../config';
import { isUniqueViolation } from '../db/errors';
import { SuperAdmin, User } from '../entities';
import { hashPassword, verifyPassword } from './password';
import { Public } from './roles.decorator';

/** Lending roles a demo sign-up may pick (every staff role). */
export const STAFF_ROLES: Role[] = ['LOAN_OFFICER', 'BRANCH_OFFICER', 'APPROVER', 'LOAN_OPERATIONS', 'COMPLIANCE', 'CREDIT_RISK', 'COLLECTOR'];
/** Token claim marking a superadmin session; it only opens the role picker and is refused by every other route. */
export const SUPERADMIN_TOKEN_TYPE = 'superadmin';
const BAD_LOGIN = 'Email or password is incorrect';
const limit = { default: { ttl: 60_000, limit: () => staffAuthLimit() } };

class SignInDto { @IsEmail() @MaxLength(254) email!: string; @IsString() @MaxLength(72) password!: string }
class SignUpDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @Length(6, 72) password!: string;
  @IsIn(STAFF_ROLES) role!: Role;
}
class SuperAdminSignInDto { @IsString() @MaxLength(64) username!: string; @IsString() @MaxLength(72) password!: string }
class DemoSignInDto { @IsEmail() email!: string }

/**
 * Staff sign-in with email and password; demo-only sign-up; and a demo-only superadmin who opens the role picker
 * to act as any seeded user. Staff tokens carry only the user id (the guard re-reads the role on every request).
 */
@Public() @Controller('auth')
export class AuthController {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(SuperAdmin) private readonly admins: Repository<SuperAdmin>,
    private readonly jwt: JwtService,
  ) {}

  @Throttle(limit) @Post('sign-in')
  async signIn(@Body() dto: SignInDto) {
    const u = await this.users.findOne({ where: { email: dto.email.trim().toLowerCase() }, select: { id: true, email: true, name: true, role: true, authorityLimitCentavos: true, passwordHash: true } });
    // Hash even for an unknown email, so timing doesn't reveal which accounts exist.
    const ok = await verifyPassword(dto.password, u?.passwordHash ?? 'scrypt$00$00');
    if (!u || !ok) throw new UnauthorizedException(BAD_LOGIN);
    return this.session(u);
  }

  /** Demo only: creates a staff account with the chosen role. Approvers get no authority limit, so they can't approve. */
  @Throttle(limit) @Post('sign-up')
  async signUp(@Body() dto: SignUpDto) {
    assertDemo();
    const email = dto.email.trim().toLowerCase();
    if (await this.users.findOne({ where: { email } })) throw new ConflictException('An account with this email already exists');
    try {
      const u = await this.users.save(this.users.create({
        email, name: dto.name.trim(), role: dto.role, authorityLimitCentavos: null, passwordHash: await hashPassword(dto.password),
      }));
      return this.session(u);
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('An account with this email already exists');
      throw e;
    }
  }

  @Throttle(limit) @Post('superadmin/sign-in')
  async superAdminSignIn(@Body() dto: SuperAdminSignInDto) {
    assertDemo();
    const a = await this.admins.findOne({ where: { username: dto.username.trim() }, select: { id: true, username: true, passwordHash: true } });
    const ok = await verifyPassword(dto.password, a?.passwordHash ?? 'scrypt$00$00');
    if (!a || !ok) throw new UnauthorizedException('Username or password is incorrect');
    return { token: this.jwt.sign({ sa: a.id, typ: SUPERADMIN_TOKEN_TYPE }), username: a.username };
  }

  /** Role picker list: demo mode and a superadmin session only. */
  @Get('demo-users')
  async demoUsers(@Headers('authorization') auth?: string) {
    assertDemo();
    await this.assertSuperAdmin(auth);
    return this.users.find({ select: { id: true, email: true, name: true, role: true }, order: { role: 'ASC', name: 'ASC' } });
  }

  /** Acts as a seeded user without their password: demo mode and a superadmin session only. */
  @Throttle(limit) @Post('demo-sign-in')
  async demoSignIn(@Body() dto: DemoSignInDto, @Headers('authorization') auth?: string) {
    assertDemo();
    await this.assertSuperAdmin(auth);
    const u = await this.users.findOne({ where: { email: dto.email } });
    if (!u) throw new NotFoundException('Unknown demo user');
    return this.session(u);
  }

  private session(u: User) {
    const { passwordHash: _omit, ...user } = u;
    return { token: this.jwt.sign({ id: u.id }), user };
  }

  private async assertSuperAdmin(auth?: string) {
    const token = (auth ?? '').replace(/^Bearer /, '');
    let claims: { sa?: unknown; typ?: unknown };
    try { claims = this.jwt.verify(token); } catch { throw new UnauthorizedException('Superadmin sign-in required'); }
    if (claims.typ !== SUPERADMIN_TOKEN_TYPE || typeof claims.sa !== 'string' || !(await this.admins.findOne({ where: { id: claims.sa } }))) {
      throw new UnauthorizedException('Superadmin sign-in required');
    }
  }
}

/** With DEMO_MODE=false, sign-up, the superadmin and the role picker do not exist (a real deployment uses SSO). */
function assertDemo() {
  if (!isDemoMode()) throw new NotFoundException();
}
