import { MigrationInterface, QueryRunner } from "typeorm";

export class RulesetActiveUnique1796019670166 implements MigrationInterface {
    name = 'RulesetActiveUnique1796019670166'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_27022dae73e6a85a05194bee27"`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_rulesets_one_active_per_status" ON "rulesets" ("status") WHERE "status" IN ('LIVE', 'SHADOW')`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."UQ_rulesets_one_active_per_status"`);
        await queryRunner.query(`CREATE INDEX "IDX_27022dae73e6a85a05194bee27" ON "rulesets" ("status") `);
    }

}
