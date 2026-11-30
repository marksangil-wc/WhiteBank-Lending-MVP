import { Injectable } from '@nestjs/common';
import { ProviderUnavailableError, SimulationMode } from '@whitebank/contracts';

/** Every simulated provider. appraisal (F5) and servicing/reminders (F7) are reserved for their tracks. */
export const PROVIDER_NAMES = ['bureau', 'kycAml', 'ocr', 'statements', 'esign', 'core', 'disbursement', 'appraisal', 'servicing', 'reminders', 'ekyc'] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];

/** Runtime switch to force outages/timeouts per simulated provider (demo + tests). */
@Injectable()
export class SimulationControl {
  private modes = Object.fromEntries(PROVIDER_NAMES.map((p) => [p, 'ok'])) as Record<ProviderName, SimulationMode>;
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
