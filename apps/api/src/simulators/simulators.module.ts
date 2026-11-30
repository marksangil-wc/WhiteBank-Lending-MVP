import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BUREAU_PORT, CORE_BANKING_PORT, DISBURSEMENT_PORT, ESIGN_PORT, KYC_AML_PORT, OCR_PORT, STATEMENTS_PORT } from '@whitebank/contracts';
import { Applicant, SimCoreLoan, SimDisbursement, SimESignEnvelope } from '../entities';
import { SimulatedESignatureAdapter } from './simulated-esign.adapter';
import { SimulatedPayslipOcrAdapter } from './simulated-ocr.adapter';
import { SimulatedStatementAnalysisAdapter } from './simulated-statements.adapter';
import { SimulatedCoreBankingAdapter } from './simulated-core-banking.adapter';
import { SimulatedDisbursementAdapter } from './simulated-disbursement.adapter';
import { SimulatedBureauAdapter } from './simulated-bureau.adapter';
import { SimulatedKycAmlAdapter } from './simulated-kyc-aml.adapter';
import { SimulationControl } from './simulation-control.service';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Applicant, SimCoreLoan, SimDisbursement, SimESignEnvelope])],
  providers: [
    SimulationControl,
    { provide: BUREAU_PORT, useClass: SimulatedBureauAdapter },
    { provide: KYC_AML_PORT, useClass: SimulatedKycAmlAdapter },
    { provide: OCR_PORT, useClass: SimulatedPayslipOcrAdapter },
    { provide: STATEMENTS_PORT, useClass: SimulatedStatementAnalysisAdapter },
    { provide: ESIGN_PORT, useClass: SimulatedESignatureAdapter },
    { provide: CORE_BANKING_PORT, useClass: SimulatedCoreBankingAdapter },
    { provide: DISBURSEMENT_PORT, useClass: SimulatedDisbursementAdapter },
  ],
  exports: [SimulationControl, BUREAU_PORT, KYC_AML_PORT, OCR_PORT, STATEMENTS_PORT, ESIGN_PORT, CORE_BANKING_PORT, DISBURSEMENT_PORT],
})
export class SimulatorsModule {}
