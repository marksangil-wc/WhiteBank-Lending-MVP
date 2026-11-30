import { Body, Controller, Get, NotFoundException, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { isDemoMode } from '../config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { IsEmail } from 'class-validator';
import { Repository } from 'typeorm';
import { User } from '../entities';
import { Public } from './roles.decorator';

class DemoSignInDto { @IsEmail() email!: string }

/** Demo sign-in for seeded staff only (no passwords; clearly a demo control). */
@Controller('auth')
export class AuthController {
  constructor(@InjectRepository(User) private readonly users: Repository<User>, private readonly jwt: JwtService) {}

  /** Only in demo mode; returns what the sign-in picker shows, nothing more. */
  @Public() @Get('demo-users')
  demoUsers() {
    assertDemo();
    return this.users.find({ select: { id: true, email: true, name: true, role: true }, order: { role: 'ASC', name: 'ASC' } });
  }

  @Public() @Throttle({ default: { ttl: 60_000, limit: 20 } }) @Post('demo-sign-in')
  async signIn(@Body() dto: DemoSignInDto) {
    assertDemo();
    const u = await this.users.findOne({ where: { email: dto.email } });
    if (!u) throw new NotFoundException('Unknown demo user');
    // The token carries only the user id; the guard reads the role from the database.
    return { token: this.jwt.sign({ id: u.id }), user: u };
  }
}

/** With DEMO_MODE=false the demo sign-in does not exist (a real deployment uses SSO instead). */
function assertDemo() {
  if (!isDemoMode()) throw new NotFoundException();
}
