import { Module } from '@nestjs/common';
import { APPRAISAL_PORT } from '@whitebank/contracts';
import { CollateralService } from './collateral.service';
import { CommitteeService } from './committee.service';
import { HomeLoanController } from './home-loan.controller';
import { SimulatedAppraisalAdapter } from './simulated-appraisal.adapter';

/** F5 track. Shared services (workflow, applications, rulesets, booking) come from the global SharedModule. */
@Module({
  controllers: [HomeLoanController],
  providers: [CollateralService, CommitteeService, { provide: APPRAISAL_PORT, useClass: SimulatedAppraisalAdapter }],
})
export class HomeLoanModule {}
