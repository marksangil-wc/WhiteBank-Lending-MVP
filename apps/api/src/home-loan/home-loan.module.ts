import { Module } from '@nestjs/common';

/** F5 track. Shared services (workflow, applications, rulesets, booking) come from the global SharedModule. */
@Module({ controllers: [], providers: [] })
export class HomeLoanModule {}
