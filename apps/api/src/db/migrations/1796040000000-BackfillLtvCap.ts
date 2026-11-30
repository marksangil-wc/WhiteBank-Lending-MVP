import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Databases seeded before F5 have rulesets without an LTV cap, so secured loans would never run the LTV rule.
 * Backfill the policy default (80%) on every ruleset that lacks one. Decisions already made keep their stored inputs.
 */
export class BackfillLtvCap1796040000000 implements MigrationInterface {
  name = 'BackfillLtvCap1796040000000';

  public async up(q: QueryRunner): Promise<void> {
    // Audit first, so the configuration history shows which versions this migration changed and why.
    await q.query(`INSERT INTO "config_events" ("action", "actorLabel", "actorId", "payload")
      SELECT 'RULESET_LTV_BACKFILLED', 'System (migration BackfillLtvCap)', NULL,
             jsonb_build_object('version', "version", 'ltvCapBps', 8000, 'reason', 'Ruleset predates the F5 LTV rule')
      FROM "rulesets" WHERE NOT ("params" ? 'ltvCapBps')`);
    await q.query(`UPDATE "rulesets" SET "params" = "params" || '{"ltvCapBps": 8000}'::jsonb WHERE NOT ("params" ? 'ltvCapBps')`);
  }

  public async down(): Promise<void> {
    // Not reversible: after up() we can't tell which rulesets originally lacked the cap. Leaving it is harmless.
  }
}
