/**
 * Resets the LOCAL demo database to a clean, freshly seeded state: drops every table, re-runs all migrations
 * and the seed. Refuses anything that isn't a local database, or when DEMO_MODE=false / NODE_ENV=production.
 * Restart the API afterwards so in-memory simulator switches are back to "ok".
 */
import { AppDataSource } from './data-source';
import { seed } from './seed';
import { isDemoMode } from '../config';

export function isSafeToReset(env: NodeJS.ProcessEnv = process.env): { ok: boolean; reason?: string } {
  if (env.NODE_ENV === 'production') return { ok: false, reason: 'NODE_ENV is production' };
  if (!isDemoMode(env)) return { ok: false, reason: 'DEMO_MODE is false' };
  const url = env.DATABASE_URL ?? '';
  let host = '';
  try { host = new URL(url).hostname; } catch { return { ok: false, reason: 'DATABASE_URL is not a valid URL' }; }
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) return { ok: false, reason: `database host ${host} is not local` };
  return { ok: true };
}

async function main() {
  const check = isSafeToReset({ ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? (AppDataSource.options as { url?: string }).url });
  if (!check.ok) throw new Error(`Refusing to reset: ${check.reason}`);
  await AppDataSource.initialize();
  await AppDataSource.dropDatabase();
  await AppDataSource.runMigrations();
  await seed(AppDataSource);
  await AppDataSource.destroy();
  console.log('Demo database reset: migrated and seeded. Restart the API so simulator switches are back to "ok".');
}

if (require.main === module) main().catch((e) => { console.error((e as Error).message); process.exit(1); });
