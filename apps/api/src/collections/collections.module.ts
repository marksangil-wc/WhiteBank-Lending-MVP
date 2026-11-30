import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { REMINDERS_PORT, SERVICING_PORT } from '@whitebank/contracts';
import { SimReminder } from '../entities/modules/collections';
import { CollectionsClock } from './clock';
import { CollectionsController, CollectionsDemoController } from './collections.controller';
import { CollectionsService } from './collections.service';
import { SimulatedRemindersAdapter } from './simulated-reminders.adapter';
import { SimulatedServicingAdapter } from './simulated-servicing.adapter';

/** F7 track. Shared services (workflow, applications, rulesets, booking) come from the global SharedModule. */
@Module({
  imports: [TypeOrmModule.forFeature([SimReminder])],
  controllers: [CollectionsController, CollectionsDemoController],
  providers: [
    CollectionsService, CollectionsClock, SimulatedServicingAdapter, SimulatedRemindersAdapter,
    { provide: SERVICING_PORT, useExisting: SimulatedServicingAdapter },
    { provide: REMINDERS_PORT, useExisting: SimulatedRemindersAdapter },
  ],
})
export class CollectionsModule {}
