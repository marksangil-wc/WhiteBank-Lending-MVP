import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomBytes } from 'crypto';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { configureApp } from '../bootstrap';
import { DEMO_PASSWORD, seed } from '../db/seed';
import { Applicant, LoanProduct } from '../entities';
import { SimulationControl } from '../simulators/simulation-control.service';

export interface Harness {
  app: INestApplication; ds: DataSource; sim: SimulationControl;
  token(email: string): Promise<string>;
  applicant(name: string): Promise<Applicant>;
  product(): Promise<LoanProduct>;
  close(): Promise<void>;
}

/** Creates a database just for this suite, so suites can run in parallel workers. */
async function createSuiteDatabase(): Promise<string> {
  const base = new URL(process.env.DATABASE_URL!);
  const name = `wb_test_${randomBytes(4).toString('hex')}`;
  const admin = new Client({ connectionString: base.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`); // name is generated above, never user input
  await admin.end();
  base.pathname = `/${name}`;
  return base.toString();
}

/** Boots the real Nest app (guards, pipes, DB) on a clean, migrated, seeded test database. */
export async function bootHarness(): Promise<Harness> {
  process.env.DATABASE_URL = await createSuiteDatabase();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication();
  configureApp(app);
  await app.init();
  const ds = app.get(DataSource);
  await ds.runMigrations();
  await seed(ds);
  const sim = app.get(SimulationControl);
  return {
    app, ds, sim,
    async token(email) {
      const r = await request(app.getHttpServer()).post('/auth/sign-in').send({ email, password: DEMO_PASSWORD }).expect(201);
      return r.body.token;
    },
    applicant: (name) => ds.getRepository(Applicant).findOneByOrFail({ fullName: name }),
    product: () => ds.getRepository(LoanProduct).findOneByOrFail({ code: 'PL-STD' }),
    close: () => app.close(),
  };
}

export const PHP = (pesos: number) => String(pesos * 100);
