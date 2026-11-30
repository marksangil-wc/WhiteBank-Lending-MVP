import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { ApplicationStatus } from '@whitebank/contracts';
import { ActivityEvent, Application } from '../entities';
import type { Role } from '@whitebank/contracts';
import { Actor, canTransition, VISIBLE_STATUSES } from './state-machine';

@Injectable()
export class WorkflowService {
  /**
   * Moves an application to a new status inside the caller's transaction and records who did it.
   * Lock the application row (pessimistic_write) before calling, so concurrent actions serialise.
   */
  async transition(m: EntityManager, app: Application, to: ApplicationStatus, actor: Actor, action: string, payload: Record<string, unknown> = {}) {
    const from = app.status;
    if (!canTransition(from, to, actor)) {
      if (actor !== 'SYSTEM' && !canTransition(from, to, 'SYSTEM')) {
        // Distinguish "wrong state" from "wrong role" for clear errors.
        const anyRoleCan = (Object.keys(VISIBLE_STATUSES) as Role[]).some((role) => canTransition(from, to, { ...actor, role }));
        if (anyRoleCan) throw new ForbiddenException(`Role ${actor.role} cannot move a case from ${from} to ${to}`);
      }
      throw new ConflictException(`Case is ${from}; it cannot move to ${to}`);
    }
    app.status = to;
    await m.save(Application, app);
    await this.log(m, app.id, actor, action, from, to, payload);
    return app;
  }

  async log(m: EntityManager, applicationId: string, actor: Actor, action: string, from: string | null, to: string | null, payload: Record<string, unknown> = {}) {
    await m.save(ActivityEvent, m.create(ActivityEvent, {
      applicationId,
      actorId: actor === 'SYSTEM' ? null : actor.id,
      actorLabel: actor === 'SYSTEM' ? 'System (decision engine)' : `${actor.name} (${actor.role})`,
      action, fromStatus: from, toStatus: to, payload,
    }));
  }
}

