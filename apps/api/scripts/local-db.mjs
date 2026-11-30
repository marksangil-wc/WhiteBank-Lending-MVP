// Local PostgreSQL without Docker: a persistent embedded server on port 5433 (same URL as docker-compose).
// Usage: pnpm db:local   (keeps running; Ctrl+C to stop). Data lives in apps/api/.pgdata (gitignored).
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '.pgdata');
const fresh = !existsSync(dir);
const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'whitebank', password: 'whitebank', port: 5433, persistent: true });
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase('whitebank_lending');
console.log('Local PostgreSQL ready on 5433. Run `pnpm db:migrate && pnpm db:seed` once. Ctrl+C to stop.');
const stop = async () => { await pg.stop(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
