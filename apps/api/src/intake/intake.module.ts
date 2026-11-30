import { Module } from '@nestjs/common';
import { IntakeController } from './intake.controller';
import { IntakeService } from './intake.service';

/** F4 track. Shared services (workflow, applications, rulesets, booking) come from the global SharedModule. */
@Module({ controllers: [IntakeController], providers: [IntakeService] })
export class IntakeModule {}
