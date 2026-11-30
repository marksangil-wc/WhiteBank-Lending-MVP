import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnv } from '../config';

loadEnv();
import { ENTITIES } from '../entities';

export const AppDataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL ?? 'postgres://whitebank:whitebank@localhost:5433/whitebank_lending',
  entities: ENTITIES,
  // .ts under ts-node, .js when compiled (never the .d.ts declaration files next to them in dist).
  migrations: [__dirname + (__filename.endsWith('.ts') ? '/migrations/*.ts' : '/migrations/*.js')],
  synchronize: false,
});
