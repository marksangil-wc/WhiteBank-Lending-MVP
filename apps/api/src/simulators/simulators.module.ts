import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BUREAU_PORT, KYC_AML_PORT } from '@whitebank/contracts';
import { Applicant } from '../entities';
import { SimulatedBureauAdapter } from './simulated-bureau.adapter';
import { SimulatedKycAmlAdapter } from './simulated-kyc-aml.adapter';
import { SimulationControl } from './simulation-control.service';

// Core banking and disbursement adapters land with the booking slice.
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Applicant])],
  providers: [
    SimulationControl,
    { provide: BUREAU_PORT, useClass: SimulatedBureauAdapter },
    { provide: KYC_AML_PORT, useClass: SimulatedKycAmlAdapter },
  ],
  exports: [SimulationControl, BUREAU_PORT, KYC_AML_PORT],
})
export class SimulatorsModule {}
