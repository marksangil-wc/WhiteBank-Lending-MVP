import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { seed } from '../db/seed';
import { Applicant, LoanProduct } from '../entities';
import { SimulationControl } from '../simulators/simulation-control.service';

export interface Harness {
  app: INestApplication; ds: DataSource; sim: SimulationControl;
  token(email: string): Promise<string>;
  applicant(name: string): Promise<Applicant>;
  product(): Promise<LoanProduct>;
  close(): Promise<void>;
}

/** Boots the real Nest app (guards, pipes, DB) on a clean, migrated, seeded test database. */
export async function bootHarness(): Promise<Harness> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  const ds = app.get(DataSource);
  await ds.dropDatabase();
  await ds.runMigrations();
  await seed(ds);
  const sim = app.get(SimulationControl);
  return {
    app, ds, sim,
    async token(email) {
      const r = await request(app.getHttpServer()).post('/auth/demo-sign-in').send({ email }).expect(201);
      return r.body.token;
    },
    applicant: (name) => ds.getRepository(Applicant).findOneByOrFail({ fullName: name }),
    product: () => ds.getRepository(LoanProduct).findOneByOrFail({ code: 'PL-STD' }),
    close: () => app.close(),
  };
}

export const PHP = (pesos: number) => String(pesos * 100);
