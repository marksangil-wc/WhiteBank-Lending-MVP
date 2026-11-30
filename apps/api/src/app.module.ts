import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApplicationsController } from './applications/applications.controller';
import { ApplicationsService } from './applications/applications.service';
import { AuthController } from './auth/auth.controller';
import { BookingController } from './booking/booking.controller';
import { BookingService } from './booking/booking.service';
import { CatalogController } from './catalog/catalog.controller';
import { AuthGuard } from './auth/auth.guard';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { AppDataSource } from './db/data-source';
import { User } from './entities';
import { HealthController } from './health/health.controller';
import { ReviewController } from './review/review.controller';
import { ReviewService } from './review/review.service';
import { SimulatorsModule } from './simulators/simulators.module';
import { WorkflowService } from './workflow/workflow.service';

const pgOptions = AppDataSource.options as PostgresConnectionOptions; // data-source.ts is always postgres

@Module({
  imports: [
    // Read DATABASE_URL at startup, not at import, so tests can point each suite at its own database.
    TypeOrmModule.forRootAsync({ useFactory: (): PostgresConnectionOptions => ({ ...pgOptions, url: process.env.DATABASE_URL ?? pgOptions.url }) }),
    TypeOrmModule.forFeature([User]),
    JwtModule.register({ global: true, secret: process.env.JWT_SECRET ?? 'change-me-dev-only', signOptions: { expiresIn: '8h' } }),
    SimulatorsModule,
  ],
  controllers: [AuthController, HealthController, CatalogController, ApplicationsController, ReviewController, BookingController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, WorkflowService, ApplicationsService, ReviewService, BookingService],
})
export class AppModule {}
