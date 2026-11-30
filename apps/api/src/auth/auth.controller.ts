import { Body, Controller, Get, NotFoundException, Post } from '@nestjs/common';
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

  @Public() @Get('demo-users')
  demoUsers() { return this.users.find({ order: { role: 'ASC', name: 'ASC' } }); }

  @Public() @Post('demo-sign-in')
  async signIn(@Body() dto: DemoSignInDto) {
    const u = await this.users.findOne({ where: { email: dto.email } });
    if (!u) throw new NotFoundException('Unknown demo user');
    return { token: this.jwt.sign({ id: u.id, role: u.role, name: u.name }), user: u };
  }
}
