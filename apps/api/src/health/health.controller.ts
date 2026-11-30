import { Body, Controller, Get, NotFoundException, Put } from '@nestjs/common';
import { isDemoMode } from '../config';
import { IsIn } from 'class-validator';
import type { SimulationMode } from '@whitebank/contracts';
import { Public, Roles } from '../auth/roles.decorator';
import { ProviderName, SimulationControl } from '../simulators/simulation-control.service';

class SetModeDto {
  @IsIn(['bureau', 'kycAml', 'ocr', 'statements', 'esign', 'core', 'disbursement']) provider!: ProviderName;
  @IsIn(['ok', 'outage', 'timeout']) mode!: SimulationMode;
}

@Controller()
export class HealthController {
  constructor(private readonly sim: SimulationControl) {}
  @Public() @Get('health') health() { return { status: 'ok' }; }
  /** Demo-only control panel for simulated providers. Readable by staff; only operations can flip it; gone when DEMO_MODE=false. */
  @Get('simulation') modes() { assertDemo(); return this.sim.all(); }
  @Roles('LOAN_OPERATIONS') @Put('simulation') set(@Body() dto: SetModeDto) { assertDemo(); this.sim.set(dto.provider, dto.mode); return this.sim.all(); }
}

function assertDemo() {
  if (!isDemoMode()) throw new NotFoundException();
}
