import { Logger, Module } from '@nestjs/common';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IDENTITY_VERIFICATION_PORT } from '@whitebank/contracts';
import { Applicant } from '../entities';
import { CustomerAccount, IdentityCheck } from '../entities/modules/customer';
import { SimulationControl } from '../simulators/simulation-control.service';
import { CaseIdentityController, CustomerAuthController, CustomerController } from './customer.controller';
import { SimulatedEkycAdapter } from './ekyc/simulated-ekyc.adapter';
import { TencentEkycAdapter, tencentEkycConfig } from './ekyc/tencent-ekyc.adapter';
import { CustomerGuard } from './customer.guard';
import { CustomerService } from './customer.service';

/** Customer mobile app API (/customer/*). Shared services (applications, workflow) come from the global SharedModule. */
@Module({
  imports: [TypeOrmModule.forFeature([CustomerAccount, IdentityCheck, Applicant])],
  controllers: [CustomerAuthController, CustomerController, CaseIdentityController],
  providers: [
    CustomerService, CustomerGuard,
    {
      // Real Tencent eKYC when TENCENT_SECRET_ID/TENCENT_SECRET_KEY are set; otherwise the simulated adapter.
      provide: IDENTITY_VERIFICATION_PORT,
      inject: [SimulationControl, getRepositoryToken(Applicant)],
      useFactory: (sim: SimulationControl, applicants: Repository<Applicant>) => {
        const cfg = tencentEkycConfig();
        new Logger('CustomerModule').log(`Identity verification: ${cfg ? `Tencent eKYC (${cfg.region})` : 'SIMULATED'}`);
        return cfg ? new TencentEkycAdapter(cfg) : new SimulatedEkycAdapter(sim, applicants);
      },
    },
  ],
})
export class CustomerModule {}
