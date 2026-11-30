import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomerAccount } from '../entities/modules/customer';
import { CustomerAuthController, CustomerController } from './customer.controller';
import { CustomerGuard } from './customer.guard';
import { CustomerService } from './customer.service';

/** Customer mobile app API (/customer/*). Shared services (applications, workflow) come from the global SharedModule. */
@Module({
  imports: [TypeOrmModule.forFeature([CustomerAccount])],
  controllers: [CustomerAuthController, CustomerController],
  providers: [CustomerService, CustomerGuard],
})
export class CustomerModule {}
