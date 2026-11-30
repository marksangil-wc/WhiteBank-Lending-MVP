import { Body, Controller, Get, Put } from '@nestjs/common';
import { IsIn } from 'class-validator';
import type { SimulationMode } from '@whitebank/contracts';
import { Public } from '../auth/roles.decorator';
import { ProviderName, SimulationControl } from '../simulators/simulation-control.service';

class SetModeDto {
  @IsIn(['bureau', 'kycAml', 'core', 'disbursement']) provider!: ProviderName;
  @IsIn(['ok', 'outage', 'timeout']) mode!: SimulationMode;
}

@Controller()
export class HealthController {
  constructor(private readonly sim: SimulationControl) {}
  @Public() @Get('health') health() { return { status: 'ok' }; }
  /** Demo-only control panel for simulated providers. */
  @Get('simulation') modes() { return this.sim.all(); }
  @Put('simulation') set(@Body() dto: SetModeDto) { this.sim.set(dto.provider, dto.mode); return this.sim.all(); }
}
