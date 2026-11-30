import { existsSync } from 'fs';
import { resolve } from 'path';

/** Loads the repo-root .env once (src/ and dist/ are both three levels below it). Real env vars win. */
export function loadEnv() {
  const file = resolve(__dirname, '../../../.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

/** The API refuses to start without a strong signing secret; there is deliberately no fallback. */
export function getJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  const s = env.JWT_SECRET;
  if (!s || s.length < 32 || /change-me/i.test(s)) {
    throw new Error('JWT_SECRET must be set to a random value of at least 32 characters (e.g. `openssl rand -hex 32`).');
  }
  return s;
}

/** Demo-only features (passwordless sign-in, provider failure switches) are on unless DEMO_MODE=false. */
export function isDemoMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DEMO_MODE !== 'false';
}

export function throttleLimit(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.THROTTLE_LIMIT ?? 300);
  return Number.isInteger(n) && n > 0 ? n : 300;
}

/** Intake uploads per client per minute (default 10), so intake can't be used to probe who is a customer. */
export function intakeUploadLimit(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.INTAKE_UPLOAD_LIMIT ?? 10);
  return Number.isInteger(n) && n > 0 ? n : 10;
}

/** Customer-app sign-up and sign-in attempts per client per minute (default 10), to slow password guessing. */
export function customerAuthLimit(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.CUSTOMER_AUTH_LIMIT ?? 10);
  return Number.isInteger(n) && n > 0 ? n : 10;
}
