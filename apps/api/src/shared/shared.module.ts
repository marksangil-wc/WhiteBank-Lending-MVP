import { Global, Module } from '@nestjs/common';
import { ApplicationsService } from '../applications/applications.service';
import { BookingService } from '../booking/booking.service';
import { RulesetsService } from '../rulesets/rulesets.service';
import { WorkflowService } from '../workflow/workflow.service';

/**
 * Services the feature tracks build on. Global, so a track's own module can inject them
 * without editing AppModule's provider list.
 */
@Global()
@Module({
  providers: [WorkflowService, RulesetsService, ApplicationsService, BookingService],
  exports: [WorkflowService, RulesetsService, ApplicationsService, BookingService],
})
export class SharedModule {}
