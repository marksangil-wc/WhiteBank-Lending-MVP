import EmbeddedPostgres from 'embedded-postgres';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { freePort } from '../../scripts/free-port.mjs';

/**
 * Starts a throwaway real PostgreSQL for the test run, so tests need no Docker.
 * Set TEST_DATABASE_URL to use an existing server instead.
 * (Plain .mjs because embedded-postgres is ESM-only and the API compiles to CommonJS.)
 */
export default async function globalSetup() {
  if (process.env.TEST_DATABASE_URL) return;
  // A free port per run, so several test runs (e.g. parallel worktrees) can't collide.
  const port = await freePort();
  process.env.WB_TEST_PG_PORT = String(port);
  const pg = new EmbeddedPostgres({
    databaseDir: mkdtempSync(join(tmpdir(), 'wb-pg-')),
    user: 'whitebank', password: 'whitebank', port, persistent: false, onLog: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('whitebank_lending_test');
  globalThis.__WB_PG__ = pg;
}
