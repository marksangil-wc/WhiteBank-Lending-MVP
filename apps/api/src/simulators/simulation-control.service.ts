import { Injectable } from '@nestjs/common';
import { ProviderUnavailableError, SimulationMode } from '@whitebank/contracts';

export type ProviderName = 'bureau' | 'kycAml' | 'ocr' | 'statements' | 'esign' | 'core' | 'disbursement';

/** Runtime switch to force outages/timeouts per simulated provider (demo + tests). */
@Injectable()
export class SimulationControl {
  private modes: Record<ProviderName, SimulationMode> = { bureau: 'ok', kycAml: 'ok', ocr: 'ok', statements: 'ok', esign: 'ok', core: 'ok', disbursement: 'ok' };
  get(p: ProviderName) { return this.modes[p]; }
  set(p: ProviderName, mode: SimulationMode) { this.modes[p] = mode; }
  all() { return { ...this.modes }; }
  async guard(p: ProviderName, timeoutMs = 50) {
    const mode = this.modes[p];
    if (mode === 'ok') return;
    if (mode === 'timeout') await new Promise((r) => setTimeout(r, timeoutMs));
    throw new ProviderUnavailableError(p, mode);
  }
}
