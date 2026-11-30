import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnv } from '../config';

loadEnv();
import { ENTITIES } from '../entities';

export const AppDataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL ?? 'postgres://whitebank:whitebank@localhost:5433/whitebank_lending',
  entities: ENTITIES,
  migrations: [__dirname + '/migrations/*.{ts,js}'],
  synchronize: false,
});
