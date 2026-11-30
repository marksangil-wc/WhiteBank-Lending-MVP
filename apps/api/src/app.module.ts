import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApplicationsController } from './applications/applications.controller';
import { AuthController } from './auth/auth.controller';
import { BookingController } from './booking/booking.controller';
import { CatalogController } from './catalog/catalog.controller';
import { AuthGuard } from './auth/auth.guard';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { AppDataSource } from './db/data-source';
import { getJwtSecret, throttleLimit } from './config';
import { SuperAdmin, User } from './entities';
import { HealthController } from './health/health.controller';
import { ComplianceController } from './compliance/compliance.controller';
import { InfoController } from './info/info.controller';
import { InfoService } from './info/info.service';
import { OffersController } from './offers/offers.controller';
import { OffersService } from './offers/offers.service';
import { RulesetsController } from './rulesets/rulesets.controller';
import { ReviewController } from './review/review.controller';
import { ReviewService } from './review/review.service';
import { SimulatorsModule } from './simulators/simulators.module';
import { CollectionsModule } from './collections/collections.module';
import { HomeLoanModule } from './home-loan/home-loan.module';
import { IntakeModule } from './intake/intake.module';
import { CustomerModule } from './customer/customer.module';
import { SharedModule } from './shared/shared.module';

const pgOptions = AppDataSource.options as PostgresConnectionOptions; // data-source.ts is always postgres

@Module({
  imports: [
    // Read DATABASE_URL at startup, not at import, so tests can point each suite at its own database.
    TypeOrmModule.forRootAsync({ useFactory: (): PostgresConnectionOptions => ({ ...pgOptions, url: process.env.DATABASE_URL ?? pgOptions.url }) }),
    TypeOrmModule.forFeature([User, SuperAdmin]),
    JwtModule.registerAsync({
      global: true,
      useFactory: () => ({ secret: getJwtSecret(), signOptions: { expiresIn: '8h', algorithm: 'HS256' }, verifyOptions: { algorithms: ['HS256'] } }),
    }),
    // Per-client request limit per minute (THROTTLE_LIMIT, default 300); sign-in has a tighter limit.
    ThrottlerModule.forRootAsync({ useFactory: () => [{ ttl: 60_000, limit: throttleLimit() }] }),
    SimulatorsModule,
    SharedModule,
    // Feature tracks register their controllers and providers in their own modules.
    IntakeModule,
    HomeLoanModule,
    CollectionsModule,
    // Customer mobile app (add-on channel).
    CustomerModule,
  ],
  controllers: [AuthController, HealthController, CatalogController, ApplicationsController, ReviewController, InfoController, ComplianceController, RulesetsController, OffersController, BookingController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_GUARD, useClass: AuthGuard }, ReviewService, InfoService, OffersService],
})
export class AppModule {}
