// Dev helper: runs a command against a throwaway embedded PostgreSQL (used to generate migrations without Docker).
// Usage: node scripts/with-embedded-pg.mjs <command...>
import EmbeddedPostgres from 'embedded-postgres';
import { spawnSync } from 'child_process';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { freePort } from './free-port.mjs';

const port = await freePort();
const pg = new EmbeddedPostgres({ databaseDir: mkdtempSync(join(tmpdir(), 'wb-gen-')), user: 'whitebank', password: 'whitebank', port, persistent: false, onLog: () => {} });
await pg.initialise();
await pg.start();
await pg.createDatabase('wb_gen');
const env = { ...process.env, DATABASE_URL: `postgres://whitebank:whitebank@localhost:${port}/wb_gen` };
const [cmd, ...args] = process.argv.slice(2);
const r = spawnSync(cmd, args, { stdio: 'inherit', env, shell: true });
await pg.stop();
process.exit(r.status ?? 1);
