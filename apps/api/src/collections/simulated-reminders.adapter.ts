import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReminderRequest, ReminderResult, RemindersPort } from '@whitebank/contracts';
import { SimReminder } from '../entities/modules/collections';
import { SimulationControl } from '../simulators/simulation-control.service';

/** SIMULATED SMS / e-mail / letter gateway. Idempotent by key; outage or timeout → nothing sent. */
@Injectable()
export class SimulatedRemindersAdapter implements RemindersPort {
  constructor(@InjectRepository(SimReminder) private readonly sent: Repository<SimReminder>, private readonly sim: SimulationControl) {}

  async send(req: ReminderRequest): Promise<ReminderResult> {
    await this.sim.guard('reminders');
    const existing = await this.sent.findOne({ where: { idempotencyKey: req.idempotencyKey } });
    if (existing) return { reference: existing.reference };
    const reference = `SIM-MSG-${req.channel}-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 900 + 100)}`;
    await this.sent.createQueryBuilder().insert().values({ idempotencyKey: req.idempotencyKey, reference }).orIgnore().execute();
    const row = await this.sent.findOneOrFail({ where: { idempotencyKey: req.idempotencyKey } });
    return { reference: row.reference };
  }
}
