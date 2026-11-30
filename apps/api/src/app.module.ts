import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApplicationsController } from './applications/applications.controller';
import { ApplicationsService } from './applications/applications.service';
import { AuthController } from './auth/auth.controller';
import { CatalogController } from './catalog/catalog.controller';
import { AuthGuard } from './auth/auth.guard';
import { AppDataSource } from './db/data-source';
import { User } from './entities';
import { HealthController } from './health/health.controller';
import { SimulatorsModule } from './simulators/simulators.module';
import { WorkflowService } from './workflow/workflow.service';

@Module({
  imports: [
    TypeOrmModule.forRoot({ ...AppDataSource.options, autoLoadEntities: false }),
    TypeOrmModule.forFeature([User]),
    JwtModule.register({ global: true, secret: process.env.JWT_SECRET ?? 'change-me-dev-only', signOptions: { expiresIn: '8h' } }),
    SimulatorsModule,
  ],
  controllers: [AuthController, HealthController, CatalogController, ApplicationsController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, WorkflowService, ApplicationsService],
})
export class AppModule {}
